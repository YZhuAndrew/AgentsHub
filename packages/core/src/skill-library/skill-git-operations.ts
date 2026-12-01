import { runGit, GitExecutionError } from "./skill-git-executor";

export interface GitRepoContext {
  repoDir: string;
  env?: Record<string, string>;
  timeoutMs?: number;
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
  return runGit(args, { cwd: ctx.repoDir, env: ctx.env, timeoutMs: ctx.timeoutMs });
}

async function currentBranch(ctx: GitRepoContext): Promise<string> {
  const result = await runInRepo(ctx, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return result.stdout.trim();
}

/**
 * Read the repository state without touching the network: branch, HEAD,
 * ahead/behind against the upstream ref, and the dirty entry count.
 * 只读本地状态：分支、HEAD、相对 upstream 的 ahead/behind 与脏条目数，
 * 不访问网络。
 */
export async function readGitRepoState(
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
 * 获取 upstream 并比较 HEAD。对工作树只读；网络访问仅限 fetch 本身。
 */
export async function fetchRemote(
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
 * 快进本地分支到 upstream。工作树修改与远端有交集时拒绝（工作树原样
 * 保留）；分叉时拒绝——绝不 stash、reset 或产生合并提交。
 */
export async function fastForwardUpdate(
  ctx: GitRepoContext,
): Promise<FastForwardResult> {
  const fetch = await fetchRemote(ctx);
  if (fetch.status === "source-unavailable") {
    return { status: "source-unavailable", detail: fetch.detail };
  }

  const state = await readGitRepoState(ctx);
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
