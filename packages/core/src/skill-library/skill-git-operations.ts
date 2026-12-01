import * as fs from "node:fs";
import * as path from "node:path";

import { runGit, GitExecutionError } from "./skill-git-executor";
import { skillGitGate } from "./skill-git-gate";

export interface GitRepoContext {
  repoDir: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  /** Global git args prepended before the subcommand (auth plumbing). */
  argvPrefix?: string[];
}

export interface GitRepoState {
  branch: string;
  headCommit: string;
  ahead: number;
  behind: number;
  dirtyCount: number;
}

export type FetchUpdateStatus =
  | "up-to-date"
  | "update-available"
  | "source-unavailable";

export interface FetchUpdateResult {
  status: FetchUpdateStatus;
  behind: number;
  /** Sanitized failure detail when status is source-unavailable. */
  detail?: string;
}

export type FastForwardStatus =
  | "updated"
  | "up-to-date"
  | "local-changes-conflict"
  | "diverged"
  | "not-fast-forward"
  | "source-unavailable";

export interface FastForwardResult {
  status: FastForwardStatus;
  /** Remote commit applied (updated) or refused (conflict/diverged). */
  commit?: string;
  detail?: string;
}

function runInRepo(
  ctx: GitRepoContext,
  args: readonly string[],
): Promise<{ stdout: string }> {
  return runGit(args, {
    cwd: ctx.repoDir,
    env: ctx.env,
    timeoutMs: ctx.timeoutMs,
    argvPrefix: ctx.argvPrefix,
  });
}

async function currentBranch(ctx: GitRepoContext): Promise<string> {
  const result = await runInRepo(ctx, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return result.stdout.trim();
}

/**
 * Read the repository state without touching the network: branch, HEAD,
 * ahead/behind against the upstream ref, and the dirty entry count.
 * Serialized per repo by the skill git gate.
 * 只读本地状态：分支、HEAD、相对 upstream 的 ahead/behind 与脏条目数。
 * 同一仓库目录由门闸串行。
 */
export function readGitRepoState(ctx: GitRepoContext): Promise<GitRepoState> {
  return skillGitGate.runExclusive(ctx.repoDir, () => readGitRepoStateUnsynced(ctx));
}

async function readGitRepoStateUnsynced(
  ctx: GitRepoContext,
): Promise<GitRepoState> {
  const branch = await currentBranch(ctx);
  const head = await runInRepo(ctx, ["rev-parse", "HEAD"]);
  let ahead = 0;
  let behind = 0;
  try {
    const counts = await runInRepo(ctx, [
      "rev-list",
      "--left-right",
      "--count",
      "HEAD...@{upstream}",
    ]);
    const [aheadRaw, behindRaw] = counts.stdout.trim().split(/\s+/);
    ahead = Number(aheadRaw ?? 0);
    behind = Number(behindRaw ?? 0);
  } catch {
    // No upstream configured: a fresh library clone always has one, so
    // zero is the honest fallback here.
    // 无 upstream 配置：库克隆总会有 upstream，此处零为诚实回退。
  }
  const dirty = await runInRepo(ctx, ["status", "--porcelain"]);
  const dirtyCount = dirty.stdout
    .split("\n")
    .filter((line) => line.trim() !== "").length;

  return {
    branch,
    headCommit: head.stdout.trim(),
    ahead,
    behind,
    dirtyCount,
  };
}

/**
 * Fetch the upstream and compare HEAD with it. Read-only against the
 * working tree; the network touch is limited to the fetch itself.
 * Serialized per repo; fetches share the bounded slot pool.
 * 获取 upstream 并比较 HEAD。对工作树只读；网络访问仅限 fetch 本身。
 * 同仓库串行；fetch 共享有上限的槽池。
 */
export function fetchRemote(ctx: GitRepoContext): Promise<FetchUpdateResult> {
  return skillGitGate.runExclusive(ctx.repoDir, () =>
    skillGitGate.runFetch(() => fetchRemoteUnsynced(ctx)),
  );
}

async function fetchRemoteUnsynced(
  ctx: GitRepoContext,
): Promise<FetchUpdateResult> {
  let hadFetchError: string | null = null;
  try {
    await runInRepo(ctx, ["fetch", "--quiet", "origin"]);
  } catch (error) {
    hadFetchError =
      error instanceof GitExecutionError ? error.stderr : String(error);
  }

  try {
    const counts = await runInRepo(ctx, [
      "rev-list",
      "--left-right",
      "--count",
      "HEAD...@{upstream}",
    ]);
    const [aheadRaw, behindRaw] = counts.stdout.trim().split(/\s+/);
    const behind = Number(behindRaw ?? 0);
    if (hadFetchError) {
      // The local upstream ref still answers; report availability honestly
      // with the sanitized fetch failure attached.
      // 本地 upstream ref 仍可回答；附脱敏后的 fetch 失败如实上报。
      return {
        status: "update-available",
        behind,
        detail: hadFetchError.slice(0, 200),
      };
    }
    return { status: behind > 0 ? "update-available" : "up-to-date", behind };
  } catch {
    return {
      status: "source-unavailable",
      behind: 0,
      detail: hadFetchError?.slice(0, 200),
    };
  }
}

/**
 * Fast-forward the local branch to the upstream. Refuses when the working
 * tree has modifications touching the incoming change (the working tree is
 * preserved verbatim) or when the branch has diverged — no stash, no
 * reset, no merge commits, ever.
 * Serialized per repo; the internal fetch runs without re-acquiring the
 * mutex.
 * 快进本地分支到 upstream。工作树修改与远端有交集时拒绝（工作树原样
 * 保留）；分叉时拒绝——绝不 stash、reset 或产生合并提交。同仓库串行；
 * 内部 fetch 不重复获取互斥锁。
 */
export function fastForwardUpdate(
  ctx: GitRepoContext,
): Promise<FastForwardResult> {
  return skillGitGate.runExclusive(ctx.repoDir, () =>
    fastForwardUpdateUnsynced(ctx),
  );
}

async function fastForwardUpdateUnsynced(
  ctx: GitRepoContext,
): Promise<FastForwardResult> {
  const fetch = await fetchRemoteUnsynced(ctx);
  if (fetch.status === "source-unavailable") {
    return { status: "source-unavailable", detail: fetch.detail };
  }

  const state = await readGitRepoStateUnsynced(ctx);
  if (state.dirtyCount > 0) {
    const porcelain = await runInRepo(ctx, ["status", "--porcelain"]);
    const changed = porcelain.stdout
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => line.slice(3).trim());
    const incoming = await runInRepo(ctx, [
      "diff",
      "--name-only",
      `HEAD...@{upstream}`,
    ]);
    const incomingPaths = incoming.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const overlap = changed.filter((file) => incomingPaths.includes(file));
    if (overlap.length > 0) {
      return {
        status: "local-changes-conflict",
        detail: overlap.join(", ").slice(0, 200),
      };
    }
  }

  if (state.ahead > 0) {
    return { status: "diverged", detail: "local commits ahead of upstream" };
  }
  if (fetch.behind === 0 && state.behind === 0) {
    return { status: "up-to-date" };
  }

  try {
    await runInRepo(ctx, ["merge", "--ff-only", "@{upstream}"]);
  } catch (error) {
    if (error instanceof GitExecutionError) {
      return { status: "not-fast-forward", detail: error.stderr.slice(0, 200) };
    }
    throw error;
  }
  const head = await runInRepo(ctx, ["rev-parse", "HEAD"]);
  return { status: "updated", commit: head.stdout.trim() };
}

export type LinkRemoteStatus =
  | "linked"
  | "already-git"
  | "fetch-failed"
  | "failed";

export interface LinkRemoteResult {
  status: LinkRemoteStatus;
  branch?: string;
  detail?: string;
}

export interface LinkRemoteInput {
  /** Remote URL to adopt (https or a local path for tests). */
  url: string;
  /** Target branch; detected from the remote HEAD when omitted. */
  branch?: string;
}

const HEAD_BRANCH_TIMEOUT_MS = 30_000;
/** Restore missing files in bounded argv chunks. */
const CHECKOUT_CHUNK_SIZE = 50;

async function isInsideGitWorkTree(ctx: GitRepoContext): Promise<boolean> {
  try {
    await runInRepo(ctx, ["rev-parse", "--is-inside-work-tree"]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Adopt a remote for a plain skill directory. Index and HEAD align to the
 * remote branch while every existing working-tree file stays byte-identical;
 * only files tracked remotely but missing locally are restored. Any failure
 * removes the `.git` created by this call so the directory stays a plain
 * directory and linking can be retried.
 * 为普通技能目录关联远端。索引与 HEAD 对齐远端分支，已有工作树文件保持
 * 字节级不变；只补全远端有而本地缺失的文件。任一步失败即删除本次创建的
 * `.git`，目录恢复为普通目录，可重试（DES-SKL-012 规定的回滚）。
 */
export function linkSkillDirectoryToRemote(
  ctx: GitRepoContext,
  input: LinkRemoteInput,
): Promise<LinkRemoteResult> {
  return skillGitGate.runExclusive(ctx.repoDir, () =>
    linkSkillDirectoryToRemoteUnsynced(ctx, input),
  );
}

async function linkSkillDirectoryToRemoteUnsynced(
  ctx: GitRepoContext,
  input: LinkRemoteInput,
): Promise<LinkRemoteResult> {
  if (await isInsideGitWorkTree(ctx)) {
    return { status: "already-git" };
  }
  await runInRepo(ctx, ["init"]);
  await runInRepo(ctx, ["remote", "add", "origin", input.url]);
  try {
    const branch = input.branch ?? (await detectRemoteHeadBranch(ctx));
    await skillGitGate.runFetch(() =>
      runInRepo(ctx, ["fetch", "--quiet", "origin", branch]),
    );
    await runInRepo(ctx, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
    await runInRepo(ctx, ["reset", "--mixed", `refs/remotes/origin/${branch}`]);
    await restoreDeletedFiles(ctx);
    await runInRepo(ctx, ["branch", "--set-upstream-to", `origin/${branch}`]);
    return { status: "linked", branch };
  } catch (error) {
    removeCreatedGitDir(ctx.repoDir);
    const detail =
      error instanceof GitExecutionError
        ? error.stderr
        : error instanceof Error
          ? error.message
          : String(error);
    const isRemoteProbeFailure =
      error instanceof GitExecutionError &&
      (error.args[0] === "fetch" ||
        (error.args[0] === "remote" && error.args[1] === "show"));
    return {
      status: isRemoteProbeFailure ? "fetch-failed" : "failed",
      detail: detail.slice(0, 200),
    };
  }
}

/** Detect the remote's default branch (`git remote show origin`). */
async function detectRemoteHeadBranch(ctx: GitRepoContext): Promise<string> {
  const result = await runInRepo(ctx, ["remote", "show", "origin"]);
  const match = result.stdout.match(/HEAD branch:\s*(\S+)/);
  if (!match) {
    throw new GitExecutionError(
      ["remote", "show", "origin"],
      "could not detect remote HEAD branch",
      1,
      "command-failed",
    );
  }
  return match[1];
}

/** Restore tracked-but-missing files; existing files are never touched. */
async function restoreDeletedFiles(ctx: GitRepoContext): Promise<void> {
  const deleted = await runInRepo(ctx, ["ls-files", "-z", "--deleted"]);
  const paths = deleted.stdout
    .split("\0")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (let index = 0; index < paths.length; index += CHECKOUT_CHUNK_SIZE) {
    await runInRepo(ctx, [
      "checkout",
      "--",
      ...paths.slice(index, index + CHECKOUT_CHUNK_SIZE),
    ]);
  }
}

/**
 * Rollback for a failed link: delete only the `.git` this operation created
 * moments ago. This is the DES-SKL-012 mandated cleanup; it never touches
 * user files inside the skill directory.
 * 关联失败的回滚：只删除本操作刚刚创建的 `.git`。这是 DES-SKL-012 规定的
 * 清理动作；绝不触碰技能目录内的用户文件。
 */
function removeCreatedGitDir(repoDir: string): void {
  try {
    fs.rmSync(path.join(repoDir, ".git"), { recursive: true, force: true });
  } catch {
    // Rollback must never mask the original failure with its own.
  }
}

export type SkillGitPublishErrorCode =
  | "NON_FAST_FORWARD"
  | "AUTH_FAILED"
  | "PUSH_FAILED";

/** Structured publish failure; stderr is sanitized before reaching callers. */
export class SkillGitPublishError extends Error {
  override name = "SkillGitPublishError";
  readonly code: SkillGitPublishErrorCode;

  constructor(code: SkillGitPublishErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.code = code;
  }
}

/** Map a raw `git push` stderr to a stable publish error code. */
export function classifyGitPushFailure(
  raw: string,
): SkillGitPublishErrorCode {
  // Local and older remotes word the same rejection as "(fetch first)".
  // 本地或旧版远端把同一拒绝表述为“(fetch first)”。
  if (/non-fast-forward|fetch first/i.test(raw)) return "NON_FAST_FORWARD";
  if (/authentication failed|invalid username or password|403/i.test(raw)) {
    return "AUTH_FAILED";
  }
  return "PUSH_FAILED";
}

export type PublishWorkingTreeStatus = "pushed" | "nothing-to-commit";

export interface PublishWorkingTreeResult {
  status: PublishWorkingTreeStatus;
  /** New commit sha when status is "pushed". */
  commitSha?: string;
  branch?: string;
}

export interface PublishWorkingTreeInput {
  /**
   * Commit scope inside the repo (a collection-repo sub-skill path, POSIX
   * separators, no leading/trailing slash). Empty commits the whole repo.
   * 提交范围（集合仓库中子技能的相对路径，POSIX 分隔符）。为空时提交整个
   * 仓库。
   */
  subDirectory?: string;
  message?: string;
  /** Branch to push to; defaults to the current branch. */
  branch?: string;
}

const PUBLISH_FALLBACK_AUTHOR = "AgentsHub";
const PUBLISH_FALLBACK_EMAIL = "agentshub@local";

function normalizePublishSubDirectory(value: string | undefined): string {
  const segments = (value ?? "")
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
  if (segments.some((segment) => segment === "..")) {
    throw new SkillGitPublishError(
      "PUSH_FAILED",
      "publish subDirectory must stay inside the repository",
    );
  }
  return segments.join("/");
}

async function readConfigValue(
  ctx: GitRepoContext,
  key: string,
): Promise<string | null> {
  try {
    const result = await runInRepo(ctx, ["config", key]);
    const trimmed = result.stdout.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

/**
 * Commit the dirty working tree (restricted to `subDirectory` when given)
 * and push the current branch to origin. Never rewrites history: a rejected
 * non-fast-forward push leaves the local commit in place for the user to
 * reconcile. Serialized per repo.
 * 提交脏工作树（可限定子目录）并推送当前分支到 origin。绝不改写历史：
 * 非快进被拒时本地提交保留，由用户决定如何处理。同仓库串行。
 */
export function publishWorkingTree(
  ctx: GitRepoContext,
  input: PublishWorkingTreeInput = {},
): Promise<PublishWorkingTreeResult> {
  return skillGitGate.runExclusive(ctx.repoDir, () =>
    publishWorkingTreeUnsynced(ctx, input),
  );
}

async function publishWorkingTreeUnsynced(
  ctx: GitRepoContext,
  input: PublishWorkingTreeInput,
): Promise<PublishWorkingTreeResult> {
  const subDirectory = normalizePublishSubDirectory(input.subDirectory);
  const scopeArgs =
    subDirectory.length > 0 ? ["--", subDirectory] : [];

  await runInRepo(ctx, ["add", "-A", ...scopeArgs]);
  const status = await runInRepo(ctx, ["status", "--porcelain", ...scopeArgs]);
  if (status.stdout.trim() === "") {
    return { status: "nothing-to-commit" };
  }

  const author = (await readConfigValue(ctx, "user.name")) || PUBLISH_FALLBACK_AUTHOR;
  const email = (await readConfigValue(ctx, "user.email")) || PUBLISH_FALLBACK_EMAIL;
  const message = input.message?.trim() || "Update skill from AgentsHub";
  // `git -c key=value` is a global option: it must precede the subcommand.
  await runInRepo(ctx, [
    "-c",
    `user.name=${author}`,
    "-c",
    `user.email=${email}`,
    "commit",
    "-m",
    message,
  ]);
  const commitSha = (await runInRepo(ctx, ["rev-parse", "HEAD"])).stdout.trim();

  const branch =
    input.branch?.trim() || (await currentBranch(ctx));
  try {
    await runInRepo(ctx, ["push", "origin", `HEAD:refs/heads/${branch}`]);
  } catch (error) {
    if (error instanceof GitExecutionError) {
      throw new SkillGitPublishError(
        classifyGitPushFailure(error.stderr),
        error.stderr.trim().slice(0, 300) || `push ${branch} failed`,
      );
    }
    throw error;
  }
  return { status: "pushed", commitSha, branch };
}
