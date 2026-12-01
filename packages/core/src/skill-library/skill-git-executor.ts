import { spawn } from "node:child_process";

/** Fail-safe default: silence for 60s or 10 minutes total kills the child. */
const DEFAULT_TOTAL_TIMEOUT_MS = 600_000;
const DEFAULT_SILENCE_TIMEOUT_MS = 60_000;

export class GitExecutionError extends Error {
  override name = "GitExecutionError";
  readonly args: string[];
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly code: "command-failed" | "timeout";

  constructor(
    args: readonly string[],
    stderr: string,
    exitCode: number | null,
    code: "command-failed" | "timeout",
  ) {
    super(redactSecrets(`git ${args.join(" ")} failed: ${stderr.trim() || `exit ${exitCode ?? "signal"}`}`));
    this.args = [...args];
    this.stderr = redactSecrets(stderr);
    this.exitCode = exitCode;
    this.code = code;
  }
}

/** Redact credentials embedded in remote URLs from any user-facing text. */
function redactSecrets(text: string): string {
  return text.replace(/(https?:\/\/)([^/\s:]+):([^@\s]+)@/g, "$1***:***@");
}

export interface RunGitContext {
  /** Working directory for the command. */
  cwd?: string;
  /** Extra environment layered over process.env (credentials, HOME…). */
  env?: Record<string, string>;
  /** Hard ceiling for the whole command. */
  timeoutMs?: number;
  /** Kill the child after this much output silence. */
  silenceMs?: number;
  /**
   * Args prepended before the subcommand, e.g. the askpass flow's
   * `["-c", "credential.helper="]`. Global `git` options only.
   * 前置于子命令的全局 git 参数（如 askpass 流程的 credential.helper 禁用）。
   */
  argvPrefix?: string[];
}

export interface RunGitResult {
  stdout: string;
}

/**
 * The one place the skill library spawns git. Desktop and CLI both inject
 * their environment (proxy, askpass, credentials) through `ctx.env`; errors
 * are sanitized before they can reach logs or UI.
 * 技能库唯一的 git 子进程入口。桌面与 CLI 都通过 ctx.env 注入环境（代理、
 * askpass、凭据）；错误在进入日志或界面之前先脱敏。
 */
export function runGit(
  args: readonly string[],
  ctx: RunGitContext = {},
): Promise<RunGitResult> {
  const totalMs = ctx.timeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
  const silenceMs = ctx.silenceMs ?? DEFAULT_SILENCE_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...(ctx.argvPrefix ?? []), ...args], {
      cwd: ctx.cwd,
      env: { ...process.env, ...ctx.env },
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let lastOutputAt = Date.now();

    const totalTimer = setTimeout(() => {
      finish(new GitExecutionError(args, "total timeout exceeded", null, "timeout"));
    }, totalMs);
    const silenceTimer = setInterval(() => {
      if (Date.now() - lastOutputAt > silenceMs) {
        finish(new GitExecutionError(args, "no output for too long", null, "timeout"));
      }
    }, Math.min(1_000, silenceMs));

    const touch = (): void => {
      lastOutputAt = Date.now();
    };
    const finish = (error: GitExecutionError): void => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      clearInterval(silenceTimer);
      child.kill("SIGTERM");
      const killTimer = setTimeout(() => child.kill("SIGKILL"), 2_000);
      killTimer.unref?.();
      reject(error);
    };

    child.stdout.on("data", (chunk: Buffer) => {
      touch();
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      touch();
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish(new GitExecutionError(args, String(error), null, "command-failed"));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      clearInterval(silenceTimer);
      if (code === 0) {
        resolve({ stdout });
      } else {
        reject(new GitExecutionError(args, stderr, code, "command-failed"));
      }
    });
  });
}

export interface CloneRepoInput {
  url: string;
  targetPath: string;
  branch?: string;
  /** Depth-1 keeps installs fast; pass null for a full history clone. */
  depth?: number | null;
  env?: Record<string, string>;
  timeoutMs?: number;
  silenceMs?: number;
}

export interface CloneRepoResult {
  branch: string;
}

/** Clone `url` into `targetPath` (must not exist) and report the branch. */
export async function cloneRepo(input: CloneRepoInput): Promise<CloneRepoResult> {
  const args = ["clone"];
  if (input.depth !== null) {
    args.push("--depth", String(input.depth ?? 1));
  }
  if (input.branch) {
    args.push("--branch", input.branch);
  }
  args.push("--", input.url, input.targetPath);
  await runGit(args, {
    env: input.env,
    timeoutMs: input.timeoutMs,
    silenceMs: input.silenceMs,
  });
  const head = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: input.targetPath,
    env: input.env,
  });
  return { branch: head.stdout.trim() || "main" };
}

/** Cheap availability probe for graceful degradation (plain-directory mode). */
export function gitAvailable(): boolean {
  try {
    const child = spawn("git", ["--version"], { stdio: "ignore" });
    const code = child.on("close", () => undefined).exitCode;
    // exitCode is null while running; --version exits immediately in
    // practice, and a missing binary makes spawn emit 'error'.
    // --version 会立即退出；二进制缺失时 spawn 触发 'error'。
    void code;
    const spawned = Boolean(child.pid);
    child.kill("SIGKILL");
    return spawned;
  } catch {
    return false;
  }
}
