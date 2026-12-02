import * as fs from "node:fs";
import * as path from "node:path";

import {
  publishWorkingTree,
  runGit,
  SkillGitPublishError,
  type RunGitContext,
} from "@agentshub/core";
import { sanitizeSkillPackageDiagnostic } from "@agentshub/core/skills/package-operation";
import type { Skill } from "@agentshub/shared/types";

import { buildGitSpawnEnv } from "./network-proxy";
import {
  createGithubCloneAuth,
  type GithubCloneAuth,
} from "./skill-installer-utils";

/**
 * Publish (sync-back) of a locally modified Skill to its git source.
 *
 * The library is the authority: both preview and publish operate directly on
 * the skill's own git working tree — preview reads `git status` (no network),
 * publish stages only the skill's subtree, commits and pushes. Authentication
 * reuses the askpass bridge so the configured GitHub PAT never reaches argv
 * or `.git/config`.
 */

export type SkillRepoPublishErrorCode =
  | "INVALID_DIRECTORY"
  | "INVALID_BRANCH"
  | "LOCAL_DIR_MISSING"
  | "PUSH_FAILED"
  | "AUTH_FAILED"
  | "NON_FAST_FORWARD";

export class SkillRepoPublishError extends Error {
  readonly code: SkillRepoPublishErrorCode;

  constructor(code: SkillRepoPublishErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.name = "SkillRepoPublishError";
    this.code = code;
  }
}

export interface SkillRepoPublishSkillInput
  extends Pick<Skill, "id" | "name"> {
  name: string;
}

/** Where the publish runs: the repo unit plus the skill's path inside it. */
export interface SkillRepoPublishGitTarget {
  /** The skill's own directory (absolute). */
  localDir: string;
  /** The git repository working tree containing the skill. */
  repoDir: string;
  /** Skill directory relative to the repo root, POSIX separators, "" = root. */
  subDirectory: string;
  /** Branch to push; detected from HEAD when omitted. */
  branch?: string;
  /** Remote URL for proxy/auth injection; omitted values run unauthenticated. */
  remoteUrl?: string;
}

export interface SkillRepoPublishPreviewOptions {
  skill: SkillRepoPublishSkillInput;
  target: SkillRepoPublishGitTarget;
}

export interface SkillRepoPublishPreviewResult {
  skillId: string;
  repositoryUrl: string;
  branch: string;
  directory: string;
  baseCommitSha: string;
  upToDate: boolean;
  changes: Array<{ path: string; status: "added" | "modified" | "deleted" }>;
}

export interface SkillRepoPublishOptions {
  skill: SkillRepoPublishSkillInput;
  target: SkillRepoPublishGitTarget;
  message?: string;
}

export interface SkillRepoPublishResult {
  skillId: string;
  commitSha: string;
  branch: string;
  pushed: boolean;
}

export type SkillRepoPublishPhase =
  | "cloning"
  | "comparing"
  | "committing"
  | "pushing";

export type SkillRepoPublishProgressListener = (
  phase: SkillRepoPublishPhase,
  clonePercent?: number,
) => void;

const GIT_COMMAND_TIMEOUT_MS = 120_000;
const SAFE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** Validate a branch ref so it can never smuggle options or traversal. */
export function validatePublishBranch(branch: string): string {
  const normalized = branch.trim();
  if (!normalized || !SAFE_REF_PATTERN.test(normalized) || normalized.includes("..")) {
    throw new SkillRepoPublishError(
      "INVALID_BRANCH",
      `Skill publish rejected unsafe branch ref: ${sanitizeSkillPackageDiagnostic(normalized)}`,
    );
  }
  return normalized;
}

function normalizeSubDirectory(value: string): string {
  const segments = value
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
  if (segments.some((segment) => segment === "..")) {
    throw new SkillRepoPublishError(
      "INVALID_DIRECTORY",
      "Skill publish subDirectory must stay inside the repository",
    );
  }
  return segments.join("/");
}

async function assertLocalDirExists(localDir: string, skillId: string): Promise<void> {
  try {
    const stat = await fs.promises.stat(localDir);
    if (!stat.isDirectory()) throw new Error("not a directory");
  } catch {
    throw new SkillRepoPublishError(
      "LOCAL_DIR_MISSING",
      `Skill publish could not read the local directory for skill ${skillId}: ${localDir}`,
    );
  }
}

interface GitContextWithCleanup {
  ctx: RunGitContext;
  dispose: () => Promise<void>;
}

/**
 * Build the git context with proxy environment and (for github.com) askpass
 * auth injected; `dispose` must run after the operation so the temp askpass
 * script is always removed.
 * 构建注入代理与（github.com）askpass 鉴权的 git 上下文；操作结束后必须
 * 调用 dispose，保证临时 askpass 脚本被清理。
 */
async function createGitContext(
  target: SkillRepoPublishGitTarget,
): Promise<GitContextWithCleanup> {
  const remoteUrl = target.remoteUrl?.trim();
  if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) {
    return {
      ctx: { cwd: target.repoDir, timeoutMs: GIT_COMMAND_TIMEOUT_MS },
      dispose: async () => undefined,
    };
  }
  let auth: GithubCloneAuth | null = null;
  try {
    auth = await createGithubCloneAuth(remoteUrl);
  } catch {
    auth = null;
  }
  const proxyEnv = await buildGitSpawnEnv(remoteUrl).catch(() => ({}));
  return {
    ctx: {
      cwd: target.repoDir,
      timeoutMs: GIT_COMMAND_TIMEOUT_MS,
      env: { ...proxyEnv, ...(auth?.env ?? {}) },
      argvPrefix: auth?.argvPrefix,
    },
    dispose: () => auth?.cleanup() ?? Promise.resolve(),
  };
}

function parsePorcelainChanges(
  porcelain: string,
): SkillRepoPublishPreviewResult["changes"] {
  const changes: SkillRepoPublishPreviewResult["changes"] = [];
  for (const line of porcelain.split("\n")) {
    if (line.trim() === "") continue;
    const status = line.slice(0, 2);
    const filePath = line.slice(3).trim();
    if (!filePath) continue;
    changes.push({
      path: filePath,
      status:
        status.includes("D")
          ? "deleted"
          : status.includes("A") || status === "??"
            ? "added"
            : "modified",
    });
  }
  return changes;
}

/**
 * Read the skill's working-tree status in place. No clone, no fetch, no
 * network write: the preview is a pure `git status` projection.
 * 原地读取技能工作树状态。无克隆、无 fetch、无网络写：预览只是 git status
 * 的投影。
 */
export async function previewSkillRepoPublish(
  options: SkillRepoPublishPreviewOptions,
): Promise<SkillRepoPublishPreviewResult> {
  const { skill, target } = options;
  await assertLocalDirExists(target.localDir, skill.id);
  const subDirectory = normalizeSubDirectory(target.subDirectory);
  const { ctx, dispose } = await createGitContext(target);
  try {
    const baseCommitSha = (
      await runGit(["rev-parse", "HEAD"], ctx)
    ).stdout.trim();
    const branch = target.branch
      ? validatePublishBranch(target.branch)
      : (
          await runGit(["rev-parse", "--abbrev-ref", "HEAD"], ctx)
        ).stdout.trim();
    const scopeArgs = subDirectory ? ["--", subDirectory] : [];
    const porcelain = await runGit(
      ["-c", "core.quotePath=false", "status", "--porcelain", "--no-renames", ...scopeArgs],
      ctx,
    );
    const changes = parsePorcelainChanges(porcelain.stdout);
    return {
      skillId: skill.id,
      repositoryUrl: target.remoteUrl?.trim() ?? "",
      branch,
      directory: subDirectory,
      baseCommitSha,
      upToDate: changes.length === 0,
      changes,
    };
  } finally {
    await dispose();
  }
}

const publishTails = new Map<string, Promise<SkillRepoPublishResult>>();

/**
 * Serialize publishes per skill so two concurrent pushes of the same skill
 * cannot interleave stage/commit/push.
 */
function serializePerSkill<T>(
  key: string,
  run: () => Promise<T>,
  tails: Map<string, Promise<unknown>>,
): Promise<T> {
  const prior = tails.get(key);
  const gate = prior ? prior.catch(() => {}) : Promise.resolve();
  const next = gate.then(run);
  const tail = next.catch(() => {});
  tails.set(key, tail);
  void tail.finally(() => {
    if (tails.get(key) === tail) {
      tails.delete(key);
    }
  });
  return next;
}

/**
 * Stage the skill subtree, commit and push — all inside the skill's own git
 * working tree via the core `publishWorkingTree` operation. Nothing is pushed
 * when there is no diff; a rejected push leaves the local commit in place.
 */
export function publishSkillToGitRepo(
  options: SkillRepoPublishOptions,
  onProgress?: SkillRepoPublishProgressListener,
): Promise<SkillRepoPublishResult> {
  return serializePerSkill(
    options.skill.id,
    () => runPublishSkillToGitRepo(options, onProgress),
    publishTails,
  );
}

async function runPublishSkillToGitRepo(
  options: SkillRepoPublishOptions,
  onProgress?: SkillRepoPublishProgressListener,
): Promise<SkillRepoPublishResult> {
  const { skill, target } = options;
  await assertLocalDirExists(target.localDir, skill.id);
  const subDirectory = normalizeSubDirectory(target.subDirectory);
  const { ctx, dispose } = await createGitContext(target);
  try {
    const baseCommitSha = (
      await runGit(["rev-parse", "HEAD"], ctx)
    ).stdout.trim();
    const branch = target.branch
      ? validatePublishBranch(target.branch)
      : (
          await runGit(["rev-parse", "--abbrev-ref", "HEAD"], ctx)
        ).stdout.trim();

    onProgress?.("comparing");
    // Core operations address the repo with `repoDir`; the direct runGit
    // calls above use the `cwd` spelling of the same context.
    // 核心操作用 repoDir 指定仓库；上面的 runGit 直调是同一上下文的
    // cwd 写法。
    const result = await publishWorkingTree(
      {
        repoDir: target.repoDir,
        env: ctx.env,
        timeoutMs: ctx.timeoutMs,
        argvPrefix: ctx.argvPrefix,
      },
      {
        subDirectory,
        message: options.message,
        branch,
      },
    );
    if (result.status === "pushed") {
      return {
        skillId: skill.id,
        commitSha: result.commitSha ?? baseCommitSha,
        branch: result.branch ?? branch,
        pushed: true,
      };
    }
    return {
      skillId: skill.id,
      commitSha: baseCommitSha,
      branch,
      pushed: false,
    };
  } catch (error) {
    // Core classifies push rejections; keep the stable codes untouched so
    // callers can match on them.
    // 核心层已归类推送失败；错误码原样保留供调用方匹配。
    if (error instanceof SkillGitPublishError) {
      throw new SkillRepoPublishError(
        error.code,
        error.message.replace(/^\[([A-Z_]+)\]\s*/, ""),
      );
    }
    throw error;
  } finally {
    await dispose();
  }
}
