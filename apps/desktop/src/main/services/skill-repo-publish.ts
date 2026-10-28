import * as childProcess from "node:child_process";
import * as crypto from "node:crypto";
import fsPromises from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import {
  sanitizeSkillPackageDiagnostic,
  sanitizeSkillPackageSourceUrl,
} from "@agentshub/core/skills/package-operation";
import type { Skill } from "@agentshub/shared/types";
import { isGitHubHost, parseGitRepo } from "@agentshub/shared/utils/git-repo";

import { buildGitSpawnEnv } from "./network-proxy";
import {
  createGithubCloneAuth,
  gitClone,
  type GithubCloneAuth,
} from "./skill-installer-utils";

/**
 * Publish (sync-back) of a locally modified Skill to its GitHub source.
 *
 * The flow is clone → diff → mirror → commit → push against a disposable
 * shallow clone under the OS temp dir; the canonical skill directory is only
 * ever read. Authentication reuses the askpass bridge from `gitClone` so the
 * configured GitHub PAT never reaches argv or `.git/config`.
 */

export type SkillRepoPublishErrorCode =
  | "SOURCE_NOT_GITHUB"
  | "INVALID_DIRECTORY"
  | "INVALID_BRANCH"
  | "LOCAL_DIR_MISSING"
  | "LINKED_LOCAL_UNSUPPORTED"
  | "CLONE_FAILED"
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
  extends Pick<
    Skill,
    "id" | "name" | "source_url" | "source_branch" | "source_directory"
  > {
  name: string;
}

export interface ResolvedSkillPublishTarget {
  repositoryUrl: string;
  branch: string;
  directory: string;
  localDir: string;
}

export interface RepoPublishDependencies {
  clone?: (
    url: string,
    destDir: string,
    branch?: string,
    onProgress?: (progress: { percent?: number }) => void,
  ) => Promise<void>;
  runGit?: (
    args: string[],
    cwd: string,
    options?: { remoteUrl?: string },
  ) => Promise<string>;
}

export interface SkillRepoPublishPreviewOptions {
  skill: SkillRepoPublishSkillInput;
  localDir: string;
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
  localDir: string;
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

const TMP_PREFIX = "prompthub-skill-publish-";
const IGNORED_ENTRY_NAMES = new Set([".DS_Store"]);
const DEFAULT_COMMIT_AUTHOR = "AgentsHub";
const DEFAULT_COMMIT_EMAIL = "agentshub@local";
const GIT_COMMAND_TIMEOUT_MS = 120_000;

/**
 * Entries ignored on both sides of the diff/mirror. Mirrors the managed-repo
 * internal dirs plus OS noise; the clone's own `.git` is excluded by name.
 */
export function isIgnoredPublishEntry(relativePath: string): boolean {
  if (!relativePath) return true;
  const segments = relativePath.split(/[\\/]+/);
  return segments.some(
    (segment) => segment === ".git" || segment === ".prompthub" || IGNORED_ENTRY_NAMES.has(segment),
  );
}

const SAFE_NAME_SEGMENT = /^[A-Za-z0-9._-]+$/;

function validateSafePathValue(
  value: string,
  code: SkillRepoPublishErrorCode,
): string {
  if (!value) return "";
  const normalized = value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!normalized) return "";
  const segments = normalized.split("/");
  for (const segment of segments) {
    if (
      segment === "" ||
      segment === "." ||
      segment === ".." ||
      !SAFE_NAME_SEGMENT.test(segment)
    ) {
      throw new SkillRepoPublishError(
        code,
        `Skill publish rejected unsafe value "${sanitizeSkillPackageSourceUrl(value)}"`,
      );
    }
  }
  return normalized;
}

/**
 * Resolve and validate everything needed to publish one skill: the source
 * must be a github.com repository, and branch/directory must be safe path
 * values so the mirror can never escape the clone directory.
 */
export function resolveSkillPublishTarget(
  skill: SkillRepoPublishSkillInput,
  localDir: string,
): ResolvedSkillPublishTarget {
  const sourceUrl = skill.source_url?.trim() ?? "";
  const parsedRepo = parseGitRepo(sourceUrl);
  if (!parsedRepo || !isGitHubHost(parsedRepo.host)) {
    throw new SkillRepoPublishError(
      "SOURCE_NOT_GITHUB",
      `Skill publish requires a github.com source_url, got: ${sanitizeSkillPackageSourceUrl(sourceUrl) || "(none)"}`,
    );
  }
  const branch = validateSafePathValue(
    skill.source_branch?.trim() ?? "",
    "INVALID_BRANCH",
  );
  const directory = validateSafePathValue(
    skill.source_directory?.trim() ?? "",
    "INVALID_DIRECTORY",
  );
  if (!localDir || !path.isAbsolute(localDir)) {
    throw new SkillRepoPublishError(
      "LOCAL_DIR_MISSING",
      `Skill publish requires an absolute local directory for skill ${skill.id}`,
    );
  }
  return {
    repositoryUrl: parsedRepo.repositoryUrl,
    branch,
    directory,
    localDir,
  };
}

interface WalkedFile {
  relativePath: string;
  absolutePath: string;
}

async function walkPublishFiles(rootDir: string): Promise<WalkedFile[]> {
  const files: WalkedFile[] = [];
  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relativePath = path
        .relative(rootDir, path.join(dir, entry.name))
        .split(path.sep)
        .join("/");
      if (isIgnoredPublishEntry(relativePath)) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        files.push({
          relativePath,
          absolutePath: path.join(dir, entry.name),
        });
      }
    }
  }
  await walk(rootDir);
  files.sort((left, right) =>
    left.relativePath < right.relativePath ? -1 : 1,
  );
  return files;
}

function hashFileContent(content: Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * File-level diff between the local skill directory and the cloned remote
 * subtree, from the perspective of "what a publish would change remotely".
 */
export async function computeRepoPublishFileChanges(
  localRoot: string,
  remoteRoot: string,
): Promise<SkillRepoPublishPreviewResult["changes"]> {
  const [localFiles, remoteFiles] = await Promise.all([
    walkPublishFiles(localRoot),
    walkPublishFiles(remoteRoot),
  ]);
  const remoteByPath = new Map(
    remoteFiles.map((file) => [file.relativePath, file]),
  );
  const localByPath = new Map(
    localFiles.map((file) => [file.relativePath, file]),
  );
  const changes: SkillRepoPublishPreviewResult["changes"] = [];

  for (const localFile of localFiles) {
    const remoteFile = remoteByPath.get(localFile.relativePath);
    if (!remoteFile) {
      changes.push({ path: localFile.relativePath, status: "added" });
      continue;
    }
    const [localHash, remoteHash] = await Promise.all([
      fsPromises
        .readFile(localFile.absolutePath)
        .then((content) => hashFileContent(content)),
      fsPromises
        .readFile(remoteFile.absolutePath)
        .then((content) => hashFileContent(content)),
    ]);
    if (localHash !== remoteHash) {
      changes.push({ path: localFile.relativePath, status: "modified" });
    }
  }
  for (const remoteFile of remoteFiles) {
    if (!localByPath.has(remoteFile.relativePath)) {
      changes.push({ path: remoteFile.relativePath, status: "deleted" });
    }
  }
  return changes;
}

function createDefaultDependencies(): Required<RepoPublishDependencies> {
  return {
    clone: (url, destDir, branch, onProgress) =>
      gitClone(url, destDir, branch, onProgress),
    runGit: async (args, cwd, options) => runGitCommand(args, cwd, options),
  };
}

async function runGitCommand(
  args: string[],
  cwd: string,
  options?: { remoteUrl?: string },
): Promise<string> {
  const remoteUrl = options?.remoteUrl;
  let auth: GithubCloneAuth | null = null;
  try {
    auth = remoteUrl ? await createGithubCloneAuth(remoteUrl) : null;
    const gitEnv = {
      ...process.env,
      ...(remoteUrl ? await buildGitSpawnEnv(remoteUrl) : {}),
      ...(auth?.env ?? {}),
    };
    const argv = [...(auth?.argvPrefix ?? []), ...args];
    return await new Promise<string>((resolve, reject) => {
      const proc = childProcess.spawn("git", argv, {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        env: gitEnv,
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        proc.kill("SIGKILL");
        reject(
          new Error(
            `git ${args[0]} timed out after ${GIT_COMMAND_TIMEOUT_MS}ms`,
          ),
        );
      }, GIT_COMMAND_TIMEOUT_MS);
      proc.stdout?.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      proc.stderr?.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve(stdout);
        } else {
          reject(
            new Error(
              `git ${args[0]} failed with code ${code}: ${sanitizeSkillPackageDiagnostic(stderr || stdout)}`,
            ),
          );
        }
      });
      proc.on("error", (error) => {
        clearTimeout(timer);
        reject(
          new Error(`git ${args[0]} error: ${sanitizeSkillPackageDiagnostic(error)}`),
        );
      });
    });
  } finally {
    await auth?.cleanup();
  }
}

/** Map a raw `git push` failure to a stable publish error code. */
export function classifyRepoPublishPushError(
  rawMessage: string,
): SkillRepoPublishErrorCode {
  if (/non-fast-forward/i.test(rawMessage)) return "NON_FAST_FORWARD";
  if (/authentication failed|invalid username or password|403/i.test(rawMessage)) {
    return "AUTH_FAILED";
  }
  return "PUSH_FAILED";
}

async function runOptionalGit(
  runGit: RepoPublishDependencies["runGit"],
  args: string[],
  cwd: string,
): Promise<string | null> {
  try {
    return (await runGit(args, cwd)).trim();
  } catch {
    return null;
  }
}

async function clonePublishRepo(
  target: ResolvedSkillPublishTarget,
  repoDir: string,
  dependencies: Required<RepoPublishDependencies>,
  notifyProgress?: SkillRepoPublishProgressListener,
): Promise<void> {
  notifyProgress?.("cloning");
  try {
    await dependencies.clone(
      target.repositoryUrl,
      repoDir,
      target.branch || undefined,
      (progress) => notifyProgress?.("cloning", progress?.percent),
    );
  } catch (error) {
    throw new SkillRepoPublishError(
      "CLONE_FAILED",
      `Skill publish clone failed for ${sanitizeSkillPackageSourceUrl(target.repositoryUrl)}: ${sanitizeSkillPackageDiagnostic(error)}`,
    );
  }
}

async function resolvePublishBranch(
  target: ResolvedSkillPublishTarget,
  repoDir: string,
  runGit: RepoPublishDependencies["runGit"],
): Promise<string> {
  if (target.branch) return target.branch;
  const headBranch = await runOptionalGit(
    runGit,
    ["rev-parse", "--abbrev-ref", "HEAD"],
    repoDir,
  );
  if (headBranch && headBranch !== "HEAD") {
    return validateSafePathValue(headBranch, "INVALID_BRANCH");
  }
  throw new SkillRepoPublishError(
    "INVALID_BRANCH",
    "Skill publish could not resolve the remote branch: detached HEAD and no source_branch",
  );
}

async function buildCommitIdentityArgs(
  repoDir: string,
  runGit: RepoPublishDependencies["runGit"],
): Promise<string[]> {
  const name = await runOptionalGit(runGit, ["config", "user.name"], repoDir);
  const email = await runOptionalGit(runGit, ["config", "user.email"], repoDir);
  const identityArgs: string[] = [];
  identityArgs.push(
    "-c",
    `user.name=${name || DEFAULT_COMMIT_AUTHOR}`,
    "-c",
    `user.email=${email || DEFAULT_COMMIT_EMAIL}`,
  );
  return identityArgs;
}

function sanitizeRelativeRepoPath(value: string): string {
  return value.split("/").filter((segment) => segment.length > 0).join("/");
}

async function mirrorLocalIntoSubtree(
  localDir: string,
  subtreeDir: string,
): Promise<void> {
  const localFiles = await walkPublishFiles(localDir);
  const localRelative = new Set(localFiles.map((file) => file.relativePath));
  await fsPromises.mkdir(subtreeDir, { recursive: true });
  const remoteFiles = await walkPublishFiles(subtreeDir);
  for (const remoteFile of remoteFiles) {
    if (!localRelative.has(remoteFile.relativePath)) {
      await fsPromises.rm(remoteFile.absolutePath, { force: true });
    }
  }
  for (const localFile of localFiles) {
    const destination = path.join(subtreeDir, localFile.relativePath);
    await fsPromises.mkdir(path.dirname(destination), { recursive: true });
    await fsPromises.copyFile(localFile.absolutePath, destination);
  }
}

function cleanupRepoDir(repoDir: string): Promise<void> {
  return fsPromises.rm(repoDir, { recursive: true, force: true }).catch(
    () => {},
  );
}

async function assertLocalDirExists(localDir: string, skillId: string) {
  try {
    const stat = await fsPromises.stat(localDir);
    if (!stat.isDirectory()) throw new Error("not a directory");
  } catch {
    throw new SkillRepoPublishError(
      "LOCAL_DIR_MISSING",
      `Skill publish could not read the local directory for skill ${skillId}: ${localDir}`,
    );
  }
}

/**
 * Clone the skill's GitHub source at its branch and diff the remote subtree
 * against the local skill directory. Read-only: never commits or pushes.
 */
export async function previewSkillRepoPublish(
  options: SkillRepoPublishPreviewOptions,
  dependencies: RepoPublishDependencies = {},
  onProgress?: SkillRepoPublishProgressListener,
): Promise<SkillRepoPublishPreviewResult> {
  const deps = { ...createDefaultDependencies(), ...dependencies };
  const target = resolveSkillPublishTarget(options.skill, options.localDir);
  await assertLocalDirExists(target.localDir, options.skill.id);
  const repoDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), TMP_PREFIX));
  try {
    await clonePublishRepo(target, repoDir, deps, onProgress);
    onProgress?.("comparing");
    const baseCommitSha = (
      (await runOptionalGit(deps.runGit, ["rev-parse", "HEAD"], repoDir)) ?? ""
    ).trim();
    const branch = await resolvePublishBranch(target, repoDir, deps.runGit);
    const subtreeDir = target.directory
      ? path.join(repoDir, ...target.directory.split("/"))
      : repoDir;
    const changes = await computeRepoPublishFileChanges(
      target.localDir,
      subtreeDir,
    );
    return {
      skillId: options.skill.id,
      repositoryUrl: target.repositoryUrl,
      branch,
      directory: sanitizeRelativeRepoPath(target.directory),
      baseCommitSha,
      upToDate: changes.length === 0,
      changes,
    };
  } finally {
    await cleanupRepoDir(repoDir);
  }
}

const publishTails = new Map<string, Promise<SkillRepoPublishResult>>();

/**
 * Serialize publishes per skill so two concurrent pushes of the same skill
 * cannot interleave clone/mirror/push stages.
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
 * Mirror the local skill directory into the cloned remote subtree, commit and
 * push. Nothing is pushed when the mirror produces no diff; every failure
 * path cleans up the temp clone and leaves local + remote untouched.
 */
export async function publishSkillToGitRepo(
  options: SkillRepoPublishOptions,
  dependencies: RepoPublishDependencies = {},
  onProgress?: SkillRepoPublishProgressListener,
): Promise<SkillRepoPublishResult> {
  return serializePerSkill(options.skill.id, () =>
    runPublishSkillToGitRepo(options, dependencies, onProgress), publishTails,
  );
}

async function runPublishSkillToGitRepo(
  options: SkillRepoPublishOptions,
  dependencies: RepoPublishDependencies,
  onProgress?: SkillRepoPublishProgressListener,
): Promise<SkillRepoPublishResult> {
  const deps = { ...createDefaultDependencies(), ...dependencies };
  const target = resolveSkillPublishTarget(options.skill, options.localDir);
  await assertLocalDirExists(target.localDir, options.skill.id);
  const repoDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), TMP_PREFIX));
  try {
    await clonePublishRepo(target, repoDir, deps, onProgress);
    const branch = await resolvePublishBranch(target, repoDir, deps.runGit);
    const baseCommitSha = (
      (await runOptionalGit(deps.runGit, ["rev-parse", "HEAD"], repoDir)) ?? ""
    ).trim();
    const subtreeDir = target.directory
      ? path.join(repoDir, ...target.directory.split("/"))
      : repoDir;
    onProgress?.("comparing");
    await mirrorLocalIntoSubtree(target.localDir, subtreeDir);

    await deps.runGit(["add", "-A"], repoDir);
    const status = await deps.runGit(["status", "--porcelain"], repoDir);
    if (!status.trim()) {
      return {
        skillId: options.skill.id,
        commitSha: baseCommitSha,
        branch,
        pushed: false,
      };
    }

    const identityArgs = await buildCommitIdentityArgs(repoDir, deps.runGit);
    const message =
      options.message?.trim() || `Update skill ${options.skill.name}`;
    // `git -c name=value` is a global option: it must precede the subcommand.
    onProgress?.("committing");
    await deps.runGit(
      [...identityArgs, "commit", "-m", message],
      repoDir,
    );

    const commitSha = (
      (await deps.runGit(["rev-parse", "HEAD"], repoDir)) || ""
    ).trim();

    try {
      onProgress?.("pushing");
      await deps.runGit(
        ["push", "origin", `HEAD:refs/heads/${branch}`],
        repoDir,
        { remoteUrl: target.repositoryUrl },
      );
    } catch (error) {
      const code = classifyRepoPublishPushError(
        error instanceof Error ? error.message : String(error),
      );
      if (code === "NON_FAST_FORWARD") {
        throw new SkillRepoPublishError(
          code,
          "Push rejected: the remote branch has newer commits. Run a source update check first, then publish again.",
        );
      }
      if (code === "AUTH_FAILED") {
        throw new SkillRepoPublishError(
          code,
          "Push rejected by the remote (authentication failed). Check the GitHub token in Settings and its write access.",
        );
      }
      throw new SkillRepoPublishError(
        code,
        `Push failed: ${sanitizeSkillPackageDiagnostic(error)}`,
      );
    }

    return {
      skillId: options.skill.id,
      commitSha,
      branch,
      pushed: true,
    };
  } finally {
    await cleanupRepoDir(repoDir);
  }
}
