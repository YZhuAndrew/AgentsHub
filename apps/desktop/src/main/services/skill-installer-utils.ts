import * as childProcess from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  sanitizeSkillPackageDiagnostic,
  sanitizeSkillPackageSourceUrl,
} from "@agentshub/core/skills/package-operation";
import fsPromises from "fs/promises";
import { getDatabase, initDatabase } from "../database";
import { readGithubTokenSetting } from "../settings/settings-readers";
import { parseGitRepo } from "@agentshub/shared/utils/git-repo";
import {
  isPrivateAddress,
  resolveGithubCloneDnsHint,
  resolvePublicAddress,
} from "./skill-installer-remote";
import {
  buildGitSpawnEnv,
  detectLocalProxy,
  getActiveNetworkProxySettings,
} from "./network-proxy";
import type { MCPServerConfig } from "@agentshub/shared/types/skill";
import {
  getPlatformById,
  getPlatformMcpRelativePath,
  getPlatformPluginsRelativePath,
  normalizeLegacySkillPathToRootTemplate,
  type SkillPlatform,
} from "@agentshub/shared/constants/platforms";
import type {
  BuiltinAgentOverrideConfig,
  CustomAgentConfig,
} from "@agentshub/shared/types";

export function validateMCPServerConfig(
  config: unknown,
  serverName: string,
): asserts config is MCPServerConfig {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(
      `Invalid MCP server config for "${serverName}": expected an object`,
    );
  }
  const candidate = config as Record<string, unknown>;
  if (typeof candidate.command !== "string" || !candidate.command.trim()) {
    throw new Error(
      `Invalid MCP server config for "${serverName}": "command" must be a non-empty string`,
    );
  }
  if (candidate.args !== undefined) {
    if (
      !Array.isArray(candidate.args) ||
      !candidate.args.every((value) => typeof value === "string")
    ) {
      throw new Error(
        `Invalid MCP server config for "${serverName}": "args" must be a string array`,
      );
    }
  }
  if (candidate.env !== undefined) {
    if (
      !candidate.env ||
      typeof candidate.env !== "object" ||
      Array.isArray(candidate.env)
    ) {
      throw new Error(
        `Invalid MCP server config for "${serverName}": "env" must be an object`,
      );
    }
    for (const [key, value] of Object.entries(
      candidate.env as Record<string, unknown>,
    )) {
      if (typeof value !== "string") {
        throw new Error(
          `Invalid MCP server config for "${serverName}": env["${key}"] must be a string`,
        );
      }
    }
  }
}

export function validateMCPConfig(config: unknown, name: string): void {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(
      `Invalid MCP config for "${name}": expected an object, got ${Array.isArray(config) ? "array" : typeof config}`,
    );
  }

  const candidate = config as Record<string, unknown>;
  if (candidate.servers !== undefined) {
    if (
      !candidate.servers ||
      typeof candidate.servers !== "object" ||
      Array.isArray(candidate.servers)
    ) {
      throw new Error(
        `Invalid MCP config for "${name}": "servers" must be an object`,
      );
    }
    for (const [serverName, serverConfig] of Object.entries(
      candidate.servers,
    )) {
      validateMCPServerConfig(serverConfig, serverName);
    }
    return;
  }

  validateMCPServerConfig(config, name);
}

/**
 * Clone abort budgets: a clone dies after 60s without any git output, or
 * after 10 minutes overall — never on wall-clock time alone, so slow links
 * transferring large skill packages (field case: 6.7MB repo at ~120KB/s)
 * can still finish while genuinely stalled clones stop promptly.
 */
export const GIT_CLONE_INACTIVITY_TIMEOUT_MS = 60_000; // 60 seconds without output
export const GIT_CLONE_OVERALL_TIMEOUT_MS = 600_000; // 10 minutes hard cap
const GIT_REMOTE_TIMEOUT_MS = 30_000; // 30 seconds

export interface CloneTimeoutGuard {
  /** Record clone activity; resets the inactivity deadline. */
  markActivity(): void;
  /** Cancel both timers; no further callbacks fire. */
  dispose(): void;
}

/**
 * Minimal timer surface the guard depends on. Injectable so tests can
 * reproduce the same-tick race where libuv has already dequeued both
 * deadline callbacks before either can clear the other.
 */
export interface CloneTimeoutScheduler {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * Two-deadline timeout guard for subprocess clones: `onInactivity` fires
 * after `inactivityMs` without a `markActivity()` call (re-armed on every
 * call), and `onOverall` fires after `overallMs` regardless of activity.
 * Whichever fires first disarms the guard permanently.
 */
export function createCloneTimeoutGuard(options: {
  inactivityMs: number;
  overallMs: number;
  onInactivity: () => void;
  onOverall: () => void;
  timers?: CloneTimeoutScheduler;
}): CloneTimeoutGuard {
  const scheduler: CloneTimeoutScheduler = options.timers ?? {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
  };
  let settled = false;
  let inactivityTimer: unknown;

  const clearInactivity = (): void => {
    if (inactivityTimer !== undefined) {
      scheduler.clearTimeout(inactivityTimer);
      inactivityTimer = undefined;
    }
  };

  const overallTimer = scheduler.setTimeout(() => {
    if (settled) return;
    settled = true;
    clearInactivity();
    options.onOverall();
  }, options.overallMs);

  const armInactivity = (): void => {
    if (settled) return;
    clearInactivity();
    inactivityTimer = scheduler.setTimeout(() => {
      if (settled) return;
      settled = true;
      scheduler.clearTimeout(overallTimer);
      options.onInactivity();
    }, options.inactivityMs);
  };
  armInactivity();

  return {
    markActivity: armInactivity,
    dispose(): void {
      if (settled) return;
      settled = true;
      scheduler.clearTimeout(overallTimer);
      clearInactivity();
    },
  };
}

function normalizeRemoteGitUrl(url: string): string {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      if (parsedUrl.protocol !== "https:") {
        return trimmed;
      }
    } catch {
      return trimmed;
    }
  }
  const parsedRepo = parseGitRepo(trimmed);
  return parsedRepo?.cloneUrl ?? trimmed;
}

function isSshStyleGitUrl(url: string): boolean {
  return /^git@[^:]+:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/.test(url);
}

async function validateRemoteGitTransportUrl(
  normalizedUrl: string,
  operation: "clone" | "remote",
): Promise<void> {
  if (isSshStyleGitUrl(normalizedUrl)) {
    return;
  }

  const parsedUrl = new URL(normalizedUrl);
  if (parsedUrl.protocol === "https:") {
    return;
  }
  if (parsedUrl.protocol === "http:") {
    const resolvedAddress = await resolvePublicAddress(parsedUrl.hostname, {
      allowPrivateNetwork: true,
    });
    if (isPrivateAddress(resolvedAddress.address)) {
      return;
    }
  }

  const noun = operation === "clone" ? "clone" : "remote";
  throw new Error(
    `Only HTTPS, private-network HTTP, or git@<host> SSH ${noun} URLs are allowed`,
  );
}

/**
 * Credentials for cloning private GitHub repositories with the user's
 * configured PAT. The token travels only in child-process environment
 * variables read by the secret-free askpass script — never in argv, the
 * clone URL, or .git/config.
 */
export interface GithubCloneAuth {
  argvPrefix: string[];
  env: NodeJS.ProcessEnv;
  cleanup: () => Promise<void>;
}

const ASKPASS_SCRIPT = `#!/bin/sh
case "$1" in
  Username*) printf '%s\n' "$CLONE_GIT_USERNAME" ;;
  Password*) printf '%s\n' "$CLONE_GIT_TOKEN" ;;
  *) exit 1 ;;
esac
`;

function isGithubHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "github.com";
  } catch {
    return false;
  }
}

export async function createGithubCloneAuth(
  url: string,
): Promise<GithubCloneAuth | null> {
  if (!isGithubHttpsUrl(url)) return null;
  let token: string | null = null;
  try {
    const db = initDatabase();
    if (db && typeof db.prepare === "function") {
      token = readGithubTokenSetting(db);
    }
  } catch {
    // Settings unavailable (early startup, tests): clone unauthenticated.
    return null;
  }
  if (!token) return null;

  const tempDir = await fsPromises.mkdtemp(
    path.join(os.tmpdir(), "prompthub-git-auth-"),
  );
  const askpassPath = path.join(tempDir, "askpass.sh");
  await fsPromises.writeFile(askpassPath, ASKPASS_SCRIPT, {
    mode: 0o700,
  });
  await fsPromises.chmod(askpassPath, 0o700);
  return {
    argvPrefix: ["-c", "credential.helper="],
    env: {
      GIT_ASKPASS: askpassPath,
      GIT_TERMINAL_PROMPT: "0",
      CLONE_GIT_USERNAME: "x-access-token",
      CLONE_GIT_TOKEN: token,
    },
    cleanup: async (): Promise<void> => {
      await fsPromises.rm(tempDir, { recursive: true, force: true }).catch(
        () => {},
      );
    },
  };
}

/** Callback shape for live git clone object-transfer progress. */
export type GitCloneProgressCallback = (detail: { percent: number }) => void;

/**
 * Parse a git `--progress` stderr chunk for an object-transfer percentage.
 * Git writes lines like `Receiving objects:  47% (470/1000)` and
 * `Receiving objects:  47% (470/1000), 1.23 MiB | 2.45 MiB/s`. Returns the most
 * recent whole-number percentage found in the chunk, or `null` when the chunk
 * carries no parseable progress line. Best-effort: never throws.
 */
export function parseGitClonePercent(chunk: string): number | null {
  if (typeof chunk !== "string" || !chunk) return null;
  let lastPercent: number | null = null;
  // git --progress updates a single line in place with carriage returns, so
  // split on both CR and LF to capture each update as its own segment.
  const segments = chunk.split(/[\r\n]+/);
  for (const segment of segments) {
    const match = segment.match(/Receiving objects:\s+(\d+)%/);
    if (!match) continue;
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      lastPercent = parsed;
    }
  }
  return lastPercent;
}

/**
 * Best-effort network diagnostics for a failed git clone: the GitHub DNS
 * redirection hint plus, when no manual proxy is configured, a suggestion to
 * use a locally detected proxy. Both lookups are bounded and never mask the
 * original failure message.
 */
async function resolveCloneNetworkHints(url: string): Promise<string[]> {
  const hints: string[] = [];
  try {
    const dnsHint = await resolveGithubCloneDnsHint(url);
    if (dnsHint) {
      hints.push(`DNS hint: ${dnsHint}`);
    }
  } catch {
    // DNS diagnostics are best-effort.
  }
  try {
    if (getActiveNetworkProxySettings().mode !== "manual") {
      const detected = await detectLocalProxy();
      if (detected) {
        hints.push(
          `local proxy detected at ${detected} - configure it under Settings > Network Proxy to route through it`,
        );
      }
    }
  } catch {
    // Proxy detection is best-effort.
  }
  return hints;
}

export function gitClone(
  url: string,
  destDir: string,
  branch?: string,
  onProgress?: GitCloneProgressCallback,
): Promise<void> {  if (!url.trim()) {
    throw new Error("Git clone URL cannot be empty");
  }
  if (url.startsWith("-")) {
    throw new Error("Git clone URL cannot start with '-'");
  }

  const normalizedUrl = normalizeRemoteGitUrl(url);

  return validateRemoteGitTransportUrl(normalizedUrl, "clone")
    .then(() => createGithubCloneAuth(normalizedUrl))
    .then(
      async (auth) => {
        // Proxy resolution is async and promise executors are synchronous,
        // so the child env is built before the executor runs. Auth variables
        // are spread last so they win over proxy conflicts.
        const gitEnv = {
          ...process.env,
          ...(await buildGitSpawnEnv(normalizedUrl)),
          ...auth?.env,
        };
        return new Promise((resolve, reject) => {
        // `--progress` forces git to emit object-transfer progress to stderr
        // even though stdout/stderr are pipes (non-TTY). Without it git stays
        // silent and we cannot report clone percentage.
        const cloneArgs = [
          ...(auth?.argvPrefix ?? []),
          "clone",
          "--depth",
          "1",
          "--progress",
        ];
        if (branch?.trim()) {
          cloneArgs.push("--branch", branch.trim());
        }
        cloneArgs.push("--", normalizedUrl, destDir);
        const proc = childProcess.spawn("git", cloneArgs, {
          stdio: ["ignore", "pipe", "pipe"],
          env: gitEnv,
        });
        const cleanupAuth = (): void => {
          void auth?.cleanup();
        };

        let stderr = "";
        let settled = false;

        // Reject with the diagnostic plus, for github.com clones, a
        // best-effort DNS redirection hint. The hint lookup is bounded and
        // never masks the original failure.
        const failWith = (message: string): void => {
          if (settled) return;
          settled = true;
          proc.kill("SIGKILL");
          void resolveCloneNetworkHints(url).then((hints) => {
            reject(new Error([message, ...hints].join(" ; ")));
          });
        };

        const guard = createCloneTimeoutGuard({
          inactivityMs: GIT_CLONE_INACTIVITY_TIMEOUT_MS,
          overallMs: GIT_CLONE_OVERALL_TIMEOUT_MS,
          onInactivity: () => {
            failWith(
              `Git clone timed out after ${GIT_CLONE_INACTIVITY_TIMEOUT_MS / 1000}s of no progress for URL: ${sanitizeSkillPackageSourceUrl(url)}`,
            );
          },
          onOverall: () => {
            failWith(
              `Git clone exceeded the maximum duration of ${GIT_CLONE_OVERALL_TIMEOUT_MS / 1000}s for URL: ${sanitizeSkillPackageSourceUrl(url)}`,
            );
          },
        });

        proc.stderr?.on("data", (data) => {
          const chunk = data.toString();
          guard.markActivity();
          stderr += chunk;
          if (onProgress) {
            const percent = parseGitClonePercent(chunk);
            if (percent !== null) {
              try {
                onProgress({ percent });
              } catch {
                // Progress callbacks must never affect the clone outcome.
              }
            }
          }
        });

        proc.on("close", (code) => {
          cleanupAuth();
          if (settled) return;
          settled = true;
          guard.dispose();
          if (code === 0) {
            if (onProgress) {
              try {
                onProgress({ percent: 100 });
              } catch {
                // Ignore callback errors on completion.
              }
            }
            resolve();
          } else {
            void resolveCloneNetworkHints(url).then((hints) => {
              reject(
                new Error(
                  `Git clone failed with code ${code}: ${sanitizeSkillPackageDiagnostic(stderr)}${
                    hints.length > 0 ? ` ; ${hints.join(" ; ")}` : ""
                  }`,
                ),
              );
            });
          }
        });

        proc.on("error", (error) => {
          cleanupAuth();
          if (settled) return;
          settled = true;
          guard.dispose();
          reject(
            new Error(
              `Git clone error: ${sanitizeSkillPackageDiagnostic(error)}`,
            ),
          );
        });
        });
      },
    );
}

export function gitListRemoteBranches(url: string): Promise<string[]> {
  if (!url.trim()) {
    throw new Error("Git remote URL cannot be empty");
  }
  if (url.startsWith("-")) {
    throw new Error("Git remote URL cannot start with '-'");
  }

  const normalizedUrl = normalizeRemoteGitUrl(url);

  return validateRemoteGitTransportUrl(normalizedUrl, "remote")
    .then(() => createGithubCloneAuth(normalizedUrl))
    .then(
      async (auth) => {
        const gitEnv = {
          ...process.env,
          ...(await buildGitSpawnEnv(normalizedUrl)),
          ...auth?.env,
        };
        return new Promise((resolve, reject) => {
        const proc = childProcess.spawn(
          "git",
          [
            ...(auth?.argvPrefix ?? []),
            "ls-remote",
            "--heads",
            "--",
            normalizedUrl,
          ],
          {
            stdio: ["ignore", "pipe", "pipe"],
            env: gitEnv,
          },
        );
        const cleanupAuth = (): void => {
          void auth?.cleanup();
        };

        let stdout = "";
        let stderr = "";
        let settled = false;

        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            proc.kill("SIGKILL");
            reject(
              new Error(
                `Git remote branch listing timed out after ${GIT_REMOTE_TIMEOUT_MS / 1000}s for URL: ${sanitizeSkillPackageSourceUrl(url)}`,
              ),
            );
          }
        }, GIT_REMOTE_TIMEOUT_MS);

        proc.stdout?.on("data", (data) => {
          stdout += data.toString();
        });

        proc.stderr?.on("data", (data) => {
          stderr += data.toString();
        });

        proc.on("close", (code) => {
          cleanupAuth();
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (code !== 0) {
            reject(
              new Error(
                `Git remote branch listing failed with code ${code}: ${sanitizeSkillPackageDiagnostic(stderr)}`,
              ),
            );
            return;
          }

          const branches = stdout
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => line.split(/\s+/u)[1] ?? "")
            .filter((ref) => ref.startsWith("refs/heads/"))
            .map((ref) => ref.replace(/^refs\/heads\//u, ""))
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b));

          resolve(branches);
        });

        proc.on("error", (error) => {
          cleanupAuth();
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          reject(
            new Error(
              `Git remote branch listing error: ${sanitizeSkillPackageDiagnostic(error)}`,
            ),
          );
        });
        });
      },
    );
}

export function gitGetCurrentBranch(repoDir: string): Promise<string | null> {
  if (!repoDir.trim()) {
    throw new Error("Git repository directory cannot be empty");
  }

  return new Promise((resolve, reject) => {
    const proc = childProcess.spawn("git", ["branch", "--show-current"], {
      cwd: repoDir,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill("SIGKILL");
        reject(
          new Error(
            `Git current branch lookup timed out after ${GIT_REMOTE_TIMEOUT_MS / 1000}s in: ${repoDir}`,
          ),
        );
      }
    }, GIT_REMOTE_TIMEOUT_MS);

    proc.stdout?.on("data", (data) => {
      stdout += data.toString();
    });

    proc.stderr?.on("data", (data) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code !== 0) {
        reject(
          new Error(
            `Git current branch lookup failed with code ${code}: ${stderr}`,
          ),
        );
        return;
      }

      const branch = stdout.trim();
      resolve(branch || null);
    });

    proc.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(new Error(`Git current branch lookup error: ${error.message}`));
    });
  });
}

export function resolvePlatformPath(template: string): string {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const localAppData =
    process.env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local");
  return template
    .replace(/^~/, home)
    .replace(/%USERPROFILE%/gi, home)
    .replace(/%APPDATA%/gi, appData)
    .replace(/%LOCALAPPDATA%/gi, localAppData);
}

let _customRootPathsCache: Record<string, string> | null = null;
let _customRootPathsCacheTs = 0;
const CUSTOM_PATHS_CACHE_TTL = 5000; // 5 seconds

let _builtinAgentOverridesCache: Record<
  string,
  BuiltinAgentOverrideConfig
> | null = null;
let _builtinAgentOverridesCacheTs = 0;

let _customAgentsCache: CustomAgentConfig[] | null = null;
let _customAgentsCacheTs = 0;

function normalizeBuiltinAgentOverrides(
  input: unknown,
): Record<string, BuiltinAgentOverrideConfig> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  return Object.entries(input as Record<string, unknown>).reduce<
    Record<string, BuiltinAgentOverrideConfig>
  >((acc, [platformId, value]) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return acc;
    }
    const record = value as Record<string, unknown>;
    acc[platformId] = {
      rootPath:
        typeof record.rootPath === "string" && record.rootPath.trim().length > 0
          ? record.rootPath.trim()
          : undefined,
      skillsRelativePath:
        typeof record.skillsRelativePath === "string" &&
        record.skillsRelativePath.trim().length > 0
          ? record.skillsRelativePath.trim().replace(/^[\\/]+|[\\/]+$/g, "")
          : undefined,
      mcpRelativePath:
        typeof record.mcpRelativePath === "string" &&
        record.mcpRelativePath.trim().length > 0
          ? record.mcpRelativePath.trim().replace(/^[\\/]+|[\\/]+$/g, "")
          : undefined,
      pluginsRelativePath:
        typeof record.pluginsRelativePath === "string" &&
        record.pluginsRelativePath.trim().length > 0
          ? record.pluginsRelativePath.trim().replace(/^[\\/]+|[\\/]+$/g, "")
          : undefined,
      rulesRelativePath:
        typeof record.rulesRelativePath === "string" &&
        record.rulesRelativePath.trim().length > 0
          ? record.rulesRelativePath.trim().replace(/^[\\/]+|[\\/]+$/g, "")
          : undefined,
      agentsRelativePath:
        typeof record.agentsRelativePath === "string" &&
        record.agentsRelativePath.trim().length > 0
          ? record.agentsRelativePath.trim().replace(/^[\\/]+|[\\/]+$/g, "")
          : undefined,
      commandsRelativePath:
        typeof record.commandsRelativePath === "string" &&
        record.commandsRelativePath.trim().length > 0
          ? record.commandsRelativePath.trim().replace(/^[\\/]+|[\\/]+$/g, "")
          : undefined,
      configRelativePaths: Array.isArray(record.configRelativePaths)
        ? record.configRelativePaths
            .filter((entry): entry is string => typeof entry === "string")
            .map((entry) => entry.trim().replace(/^[\\/]+|[\\/]+$/g, ""))
            .filter((entry) => entry.length > 0)
        : undefined,
    };
    return acc;
  }, {});
}

function joinRootRelativePath(rootDir: string, relativePath: string): string {
  return path.join(rootDir, ...relativePath.split(/[\\/]+/).filter(Boolean));
}

export function getDefaultMcpRelativePath(
  platformId?: string,
): string | undefined {
  return platformId ? getPlatformMcpRelativePath(platformId) : "mcp.json";
}

export function getDefaultPluginsRelativePath(
  platformId?: string,
): string | undefined {
  return platformId ? getPlatformPluginsRelativePath(platformId) : undefined;
}

function deriveLegacyRootPathMap(
  overrides: Record<string, BuiltinAgentOverrideConfig>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(overrides).flatMap(([platformId, value]) =>
      typeof value.rootPath === "string" && value.rootPath.trim().length > 0
        ? [[platformId, value.rootPath.trim()] as const]
        : [],
    ),
  );
}

function hasBuiltinAgentOverrideConfig(
  override: BuiltinAgentOverrideConfig | undefined,
): boolean {
  if (!override) {
    return false;
  }

  return (
    Boolean(override.rootPath?.trim()) ||
    Boolean(override.skillsRelativePath?.trim()) ||
    Boolean(override.mcpRelativePath?.trim()) ||
    Boolean(override.pluginsRelativePath?.trim()) ||
    Boolean(override.rulesRelativePath?.trim()) ||
    Boolean(override.agentsRelativePath?.trim()) ||
    Boolean(override.commandsRelativePath?.trim()) ||
    Boolean(
      override.configRelativePaths?.some((entry) => entry.trim().length > 0),
    )
  );
}

function parseJsonSetting<T>(rawValue: string | undefined, fallback: T): T {
  if (!rawValue) {
    return fallback;
  }

  return JSON.parse(rawValue) as T;
}

function readBuiltinAgentOverridesFromSettings(): Record<
  string,
  BuiltinAgentOverrideConfig
> {
  const now = Date.now();
  if (
    _builtinAgentOverridesCache &&
    now - _builtinAgentOverridesCacheTs < CUSTOM_PATHS_CACHE_TTL
  ) {
    return _builtinAgentOverridesCache;
  }

  try {
    const db = getDatabase();
    if (!db || typeof db.prepare !== "function") {
      _builtinAgentOverridesCache = {};
      _builtinAgentOverridesCacheTs = now;
      return _builtinAgentOverridesCache;
    }

    const stmt = db.prepare("SELECT value FROM settings WHERE key = ?");
    const overridesRow = stmt.get("builtinAgentOverrides") as
      | { value: string }
      | undefined;
    const rootRow = stmt.get("customPlatformRootPaths") as
      | { value: string }
      | undefined;
    const legacyRow = stmt.get("customSkillPlatformPaths") as
      | { value: string }
      | undefined;

    const parsedOverrides = normalizeBuiltinAgentOverrides(
      parseJsonSetting(overridesRow?.value, {}),
    );
    if (Object.keys(parsedOverrides).length > 0) {
      _builtinAgentOverridesCache = parsedOverrides;
      _builtinAgentOverridesCacheTs = now;
      return _builtinAgentOverridesCache;
    }

    const parsedRootPaths = normalizeBuiltinAgentOverrides(
      Object.fromEntries(
        Object.entries(
          parseJsonSetting<Record<string, string>>(rootRow?.value, {}),
        ).map(([platformId, rootPath]) => [platformId, { rootPath }]),
      ),
    );
    if (Object.keys(parsedRootPaths).length > 0) {
      _builtinAgentOverridesCache = parsedRootPaths;
      _builtinAgentOverridesCacheTs = now;
      return _builtinAgentOverridesCache;
    }

    const parsedLegacyPaths = parseJsonSetting<Record<string, string>>(
      legacyRow?.value,
      {},
    );
    _builtinAgentOverridesCache = normalizeBuiltinAgentOverrides(
      Object.fromEntries(
        Object.entries(parsedLegacyPaths).map(([platformId, value]) => {
          const platform = getPlatformById(platformId);
          if (!platform) {
            return [platformId, { rootPath: value }];
          }
          return [
            platformId,
            { rootPath: migrateLegacySkillPathToRootPath(platform, value) },
          ];
        }),
      ),
    );
    _builtinAgentOverridesCacheTs = now;
    return _builtinAgentOverridesCache;
  } catch (error) {
    console.warn("Failed to read built-in agent overrides:", error);
    _builtinAgentOverridesCache = {};
    _builtinAgentOverridesCacheTs = now;
    return _builtinAgentOverridesCache;
  }
}

function readPlatformRootPathsFromSettings(): Record<string, string> {
  const now = Date.now();
  if (
    _customRootPathsCache &&
    now - _customRootPathsCacheTs < CUSTOM_PATHS_CACHE_TTL
  ) {
    return _customRootPathsCache;
  }
  try {
    _customRootPathsCache = deriveLegacyRootPathMap(
      readBuiltinAgentOverridesFromSettings(),
    );
    _customRootPathsCacheTs = now;
    return _customRootPathsCache;
  } catch (error) {
    console.warn("Failed to read custom platform root paths:", error);
    _customRootPathsCache = {};
    _customRootPathsCacheTs = now;
    return _customRootPathsCache;
  }
}

export function readCustomAgentsFromSettings(): CustomAgentConfig[] {
  const now = Date.now();
  if (_customAgentsCache && now - _customAgentsCacheTs < CUSTOM_PATHS_CACHE_TTL) {
    return _customAgentsCache;
  }
  const cache = (value: CustomAgentConfig[]): CustomAgentConfig[] => {
    _customAgentsCache = value;
    _customAgentsCacheTs = now;
    return value;
  };
  try {
    const db = getDatabase();
    if (!db || typeof db.prepare !== "function") {
      return cache([]);
    }
    const stmt = db.prepare("SELECT value FROM settings WHERE key = ?");
    const row = stmt.get("customAgents") as { value: string } | undefined;
    if (!row?.value) {
      return cache([]);
    }
    const parsed = JSON.parse(row.value) as unknown;
    if (!Array.isArray(parsed)) {
      return cache([]);
    }
    return cache(
      parsed.filter(
        (entry): entry is CustomAgentConfig =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as CustomAgentConfig).id === "string" &&
          typeof (entry as CustomAgentConfig).name === "string" &&
          typeof (entry as CustomAgentConfig).rootPath === "string",
      ),
    );
  } catch (error) {
    console.warn("Failed to read custom agents from settings:", error);
    return cache([]);
  }
}

export function getCustomAgentPlatforms(): SkillPlatform[] {
  return readCustomAgentsFromSettings()
    .filter((agent) => agent.enabled !== false)
    .map((agent) => ({
      id: agent.id,
      name: agent.name,
      icon: "Bot",
      rootDir: {
        darwin: agent.rootPath,
        win32: agent.rootPath,
        linux: agent.rootPath,
      },
      skillsRelativePath: agent.skillsRelativePath || "skills",
      mcpRelativePath: agent.mcpRelativePath || undefined,
      pluginsRelativePath: agent.pluginsRelativePath || undefined,
      globalRuleFile: agent.rulesRelativePath || undefined,
      configFiles: agent.configRelativePaths || [],
      isCustom: true,
    }));
}

export function getConfiguredBuiltinAgentPlatformIds(): string[] {
  return Object.entries(readBuiltinAgentOverridesFromSettings())
    .filter(([, override]) => hasBuiltinAgentOverrideConfig(override))
    .map(([platformId]) => platformId);
}

/**
 * Invalidate the cached custom platform paths so the next call reads from DB.
 */
export function invalidateCustomPathsCache(): void {
  _customRootPathsCache = null;
  _customRootPathsCacheTs = 0;
  _builtinAgentOverridesCache = null;
  _builtinAgentOverridesCacheTs = 0;
  _customAgentsCache = null;
  _customAgentsCacheTs = 0;
}

export function getBuiltinAgentOverride(
  platformId: string,
): BuiltinAgentOverrideConfig | undefined {
  return readBuiltinAgentOverridesFromSettings()[platformId];
}

export function getPlatformRootDir(
  platform: SkillPlatform,
  overrides?: Record<string, string>,
  options: {
    environment?: NodeJS.ProcessEnv;
    pathExists?: (candidate: string) => boolean;
    cwd?: string;
  } = {},
): string {
  const builtinOverride = getBuiltinAgentOverride(platform.id);
  const overridePath =
    overrides?.[platform.id] ??
    builtinOverride?.rootPath ??
    readPlatformRootPathsFromSettings()[platform.id];

  if (typeof overridePath === "string" && overridePath.trim()) {
    return resolvePlatformPath(overridePath.trim());
  }

  const osKey = process.platform as "darwin" | "win32" | "linux";
  const template = platform.rootDir[osKey] || platform.rootDir.linux;
  const primaryRoot = resolvePlatformPath(template);
  if (!platform.rootEnvironmentVariable && !platform.rootDirFallbacks) {
    return primaryRoot;
  }

  const environment = options.environment ?? process.env;
  const pathExists = options.pathExists ?? fs.existsSync;
  const currentEnvironmentRoot = normalizeEnvironmentRoot(
    environment[platform.rootEnvironmentVariable || ""],
    platform.environmentRootRelativeToCwd,
    options.cwd,
  );
  if (currentEnvironmentRoot) return currentEnvironmentRoot;
  if (pathExists(primaryRoot)) return primaryRoot;

  const legacyEnvironmentRoot = normalizeEnvironmentRoot(
    environment[platform.legacyRootEnvironmentVariable || ""],
    false,
    options.cwd,
  );
  if (legacyEnvironmentRoot) return legacyEnvironmentRoot;

  for (const fallback of platform.rootDirFallbacks?.[osKey] || []) {
    const candidate = resolvePlatformPath(fallback);
    if (pathExists(candidate)) return candidate;
  }
  return primaryRoot;
}

function normalizeEnvironmentRoot(
  value: string | undefined,
  allowRelative = false,
  cwd = process.cwd(),
): string | null {
  if (!value?.trim() || value.includes("\0")) return null;
  const resolved = resolvePlatformPath(value.trim());
  if (path.isAbsolute(resolved)) return path.normalize(resolved);
  return allowRelative ? path.resolve(cwd, resolved) : null;
}

export function getPlatformSkillsDir(
  platform: SkillPlatform,
  overrides?: Record<string, string>,
): string {
  const rootDir = getPlatformRootDir(platform, overrides);
  const relativePath =
    getBuiltinAgentOverride(platform.id)?.skillsRelativePath ||
    platform.skillsRelativePath;

  return joinRootRelativePath(rootDir, relativePath);
}

export function getPlatformGlobalRulePath(
  platform: SkillPlatform,
  overrides?: Record<string, string>,
): string | null {
  const relativePath =
    getBuiltinAgentOverride(platform.id)?.rulesRelativePath ||
    platform.globalRuleFile;

  if (!relativePath) {
    return null;
  }

  const rootDir = getPlatformRootDir(platform, overrides);
  return joinRootRelativePath(rootDir, relativePath);
}

export function getPlatformPluginDir(
  platform: SkillPlatform,
  overrides?: Record<string, string>,
): string {
  const rootDir = getPlatformRootDir(platform, overrides);
  const relativePath =
    getBuiltinAgentOverride(platform.id)?.pluginsRelativePath ||
    getDefaultPluginsRelativePath(platform.id);

  if (!relativePath) {
    throw new Error(`${platform.name} does not support Agent Plugin packages`);
  }

  return joinRootRelativePath(rootDir, relativePath);
}

export function migrateLegacySkillPathToRootPath(
  platform: SkillPlatform,
  legacySkillPath: string,
): string {
  return resolvePlatformPath(
    normalizeLegacySkillPathToRootTemplate(platform, legacySkillPath),
  );
}
