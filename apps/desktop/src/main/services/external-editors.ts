import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { sanitizeSkillPackageDiagnostic } from "@agentshub/core/skills/package-operation";

/**
 * Open Skill files with the user's installed external editors (Typora, Zed,
 * VS Code, …) and watch the opened file so the in-app editor can refresh
 * when the editor saves. Detection is catalog-based (stat app bundles /
 * PATH lookups); sessions are deduped per file path with a cap, a maximum
 * lifetime, and self-cleanup on deletion or watcher errors.
 */

export type ExternalEditorErrorCode =
  | "EXTERNAL_EDITOR_UNKNOWN"
  | "EXTERNAL_EDITOR_FILE_NOT_FOUND"
  | "EXTERNAL_EDITOR_LAUNCH_FAILED";

export class ExternalEditorError extends Error {
  readonly code: ExternalEditorErrorCode;

  constructor(code: ExternalEditorErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.name = "ExternalEditorError";
    this.code = code;
  }
}

export interface ExternalEditorCatalogEntry {
  id: string;
  name: string;
  /** macOS `.app` bundle names (without extension) probed under Applications. */
  macBundleNames: string[];
  /** Windows executables probed via PATH. */
  win32Commands: string[];
  /** Linux executables probed via PATH. */
  linuxCommands: string[];
}

export const EXTERNAL_EDITOR_CATALOG: ExternalEditorCatalogEntry[] = [
  {
    id: "vscode",
    name: "Visual Studio Code",
    macBundleNames: ["Visual Studio Code"],
    win32Commands: ["code"],
    linuxCommands: ["code"],
  },
  {
    id: "zed",
    name: "Zed",
    macBundleNames: ["Zed"],
    win32Commands: ["zed"],
    linuxCommands: ["zed"],
  },
  {
    id: "cursor",
    name: "Cursor",
    macBundleNames: ["Cursor"],
    win32Commands: ["cursor"],
    linuxCommands: ["cursor"],
  },
  {
    id: "windsurf",
    name: "Windsurf",
    macBundleNames: ["Windsurf"],
    win32Commands: ["windsurf"],
    linuxCommands: ["windsurf"],
  },
  {
    id: "typora",
    name: "Typora",
    macBundleNames: ["Typora"],
    win32Commands: ["Typora"],
    linuxCommands: ["typora"],
  },
  {
    id: "sublime",
    name: "Sublime Text",
    macBundleNames: ["Sublime Text"],
    win32Commands: ["subl"],
    linuxCommands: ["subl"],
  },
  {
    id: "obsidian",
    name: "Obsidian",
    macBundleNames: ["Obsidian"],
    win32Commands: ["obsidian"],
    linuxCommands: ["obsidian"],
  },
  {
    id: "coteditor",
    name: "CotEditor",
    macBundleNames: ["CotEditor"],
    win32Commands: [],
    linuxCommands: [],
  },
  {
    id: "bbedit",
    name: "BBEdit",
    macBundleNames: ["BBEdit"],
    win32Commands: [],
    linuxCommands: [],
  },
  {
    id: "macvim",
    name: "MacVim",
    macBundleNames: ["MacVim"],
    win32Commands: [],
    linuxCommands: ["mvim"],
  },
  {
    id: "nova",
    name: "Nova",
    macBundleNames: ["Nova"],
    win32Commands: [],
    linuxCommands: [],
  },
  {
    id: "textmate",
    name: "TextMate",
    macBundleNames: ["TextMate"],
    win32Commands: [],
    linuxCommands: [],
  },
  {
    id: "webstorm",
    name: "WebStorm",
    macBundleNames: ["WebStorm"],
    win32Commands: [],
    linuxCommands: ["webstorm"],
  },
];

export interface ExternalEditorsDependencies {
  platform?: NodeJS.Platform;
  homedir?: string;
  fileExists?: (candidatePath: string) => Promise<boolean>;
  appBundleExists?: (candidatePath: string) => Promise<boolean>;
  commandExists?: (command: string) => Promise<boolean>;
  execOpen?: (args: string[]) => Promise<void>;
  watch?: (
    dir: string,
    handlers: {
      onEvent: (event: string, filename: string | null) => void;
      onError: (error: unknown) => void;
    },
  ) => { close(): void };
  now?: () => number;
}

const DEBOUNCE_MS = 400;
const MAX_SESSIONS = 8;
const SESSION_MAX_LIFETIME_MS = 2 * 60 * 60 * 1000;
const DELETE_CHECK_DELAY_MS = 50;

interface WatchSession {
  filePath: string;
  onChange: (filePath: string) => void;
  watcher: { close(): void };
  debounceTimer: NodeJS.Timeout | null;
  deleteCheckTimer: NodeJS.Timeout | null;
  lifetimeTimer: NodeJS.Timeout;
  createdAt: number;
}

const sessions = new Map<string, WatchSession>();

function createDefaultDependencies(): Required<ExternalEditorsDependencies> {
  const platform = process.platform;
  return {
    platform,
    homedir: os.homedir(),
    fileExists: async (candidatePath) => {
      try {
        return (await fs.promises.stat(candidatePath)).isFile();
      } catch {
        return false;
      }
    },
    appBundleExists: async (candidatePath) => {
      try {
        return (await fs.promises.stat(candidatePath)).isDirectory();
      } catch {
        return false;
      }
    },
    commandExists: (command) =>
      new Promise((resolve) => {
        const lookup = platform === "win32" ? "where" : "which";
        const proc = childProcess.spawn(lookup, [command], {
          stdio: "ignore",
        });
        proc.on("close", (code) => resolve(code === 0));
        proc.on("error", () => resolve(false));
      }),
    execOpen: (args) =>
      new Promise<void>((resolve, reject) => {
        if (platform === "darwin") {
          const proc = childProcess.spawn("open", args, { stdio: "ignore" });
          let stderr = "";
          proc.stderr?.on("data", (chunk) => {
            stderr += chunk.toString();
          });
          proc.on("close", (code) => {
            if (code === 0) {
              resolve();
            } else {
              reject(
                new Error(
                  `open failed with code ${code}: ${sanitizeSkillPackageDiagnostic(stderr)}`,
                ),
              );
            }
          });
          proc.on("error", (error) =>
            reject(
              new Error(
                `open error: ${sanitizeSkillPackageDiagnostic(error)}`,
              ),
            ),
          );
          return;
        }
        // Windows/Linux: launch the editor detached; its lifetime is not ours.
        const child = childProcess.spawn(args[0], args.slice(1), {
          detached: true,
          stdio: "ignore",
        });
        child.unref();
        child.on("error", (error) =>
          reject(
            new Error(
              `${args[0]} launch error: ${sanitizeSkillPackageDiagnostic(error)}`,
            ),
          ),
        );
        resolve();
      }),
    watch: (dir, handlers) => {
      const watcher = fs.watch(dir, { persistent: false }, (event, filename) =>
        handlers.onEvent(event, filename ?? ""),
      );
      watcher.on("error", handlers.onError);
      return watcher;
    },
    now: () => Date.now(),
  };
}

async function resolveFilePath(
  filePath: string,
  deps: Required<ExternalEditorsDependencies>,
): Promise<void> {
  if (await deps.fileExists(filePath)) return;
  throw new ExternalEditorError(
    "EXTERNAL_EDITOR_FILE_NOT_FOUND",
    `External editor target does not exist or is not a file: ${filePath}`,
  );
}

/** Editors from the catalog that are actually installed on this machine. */
export async function listInstalledEditors(
  dependencies: ExternalEditorsDependencies = {},
): Promise<Array<{ id: string; name: string }>> {
  const deps = { ...createDefaultDependencies(), ...dependencies };
  const installed: Array<{ id: string; name: string }> = [];
  for (const entry of EXTERNAL_EDITOR_CATALOG) {
    if (deps.platform === "darwin") {
      const candidates = entry.macBundleNames.flatMap((bundle) => [
        path.join("/Applications", `${bundle}.app`),
        path.join(deps.homedir, "Applications", `${bundle}.app`),
      ]);
      let found = false;
      for (const candidate of candidates) {
        if (await deps.appBundleExists(candidate)) {
          found = true;
          break;
        }
      }
      if (found) {
        installed.push({ id: entry.id, name: entry.name });
      }
      continue;
    }
    const commands =
      deps.platform === "win32" ? entry.win32Commands : entry.linuxCommands;
    for (const command of commands) {
      if (await deps.commandExists(command)) {
        installed.push({ id: entry.id, name: entry.name });
        break;
      }
    }
  }
  return installed;
}

function closeSession(filePath: string): void {
  const session = sessions.get(filePath);
  if (!session) return;
  sessions.delete(filePath);
  if (session.debounceTimer) clearTimeout(session.debounceTimer);
  if (session.deleteCheckTimer) clearTimeout(session.deleteCheckTimer);
  clearTimeout(session.lifetimeTimer);
  try {
    session.watcher.close();
  } catch {
    // Watcher may already be closed by the OS; cleanup is best-effort.
  }
}

function evictOverflowSessions(): void {
  while (sessions.size > MAX_SESSIONS) {
    let oldestPath: string | null = null;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [filePath, session] of sessions) {
      if (session.createdAt < oldestAt) {
        oldestAt = session.createdAt;
        oldestPath = filePath;
      }
    }
    if (!oldestPath) return;
    closeSession(oldestPath);
  }
}

/**
 * Open a file with the requested external editor and establish a watch
 * session for it. Fails with a typed error when the editor id, file path, or
 * launch is invalid; the watch session only exists after a successful open.
 */
export async function openFileWithEditor(
  request: {
    editorId?: string;
    appPath?: string;
    filePath: string;
  },
  dependencies: ExternalEditorsDependencies = {},
): Promise<{ opened: boolean; watchPath: string }> {
  const deps = { ...createDefaultDependencies(), ...dependencies };
  await resolveFilePath(request.filePath, deps);

  let args: string[];
  if (deps.platform === "darwin") {
    let appName = request.appPath?.trim();
    if (!appName) {
      const entry = EXTERNAL_EDITOR_CATALOG.find(
        (candidate) => candidate.id === request.editorId,
      );
      if (!entry) {
        throw new ExternalEditorError(
          "EXTERNAL_EDITOR_UNKNOWN",
          `Unknown external editor id: ${request.editorId ?? "(none)"}`,
        );
      }
      appName = entry.name;
    }
    args = ["-a", appName, request.filePath];
  } else {
    const entry = EXTERNAL_EDITOR_CATALOG.find(
      (candidate) => candidate.id === request.editorId,
    );
    if (!entry) {
      throw new ExternalEditorError(
        "EXTERNAL_EDITOR_UNKNOWN",
        `Unknown external editor id: ${request.editorId ?? "(none)"}`,
      );
    }
    const commands =
      deps.platform === "win32" ? entry.win32Commands : entry.linuxCommands;
    if (commands.length === 0) {
      throw new ExternalEditorError(
        "EXTERNAL_EDITOR_UNKNOWN",
        `Editor ${entry.id} has no ${deps.platform} launcher configured`,
      );
    }
    args = [commands[0], request.filePath];
  }

  try {
    await deps.execOpen(args);
  } catch (error) {
    throw new ExternalEditorError(
      "EXTERNAL_EDITOR_LAUNCH_FAILED",
      `Failed to launch external editor for ${request.filePath}: ${sanitizeSkillPackageDiagnostic(error)}`,
    );
  }
  return { opened: true, watchPath: request.filePath };
}

/**
 * Start (or reuse) the watch session for an opened file. Sessions are
 * deduped per path; events for other files in the same directory are
 * filtered out and rapid saves are debounced into a single callback.
 * Atomic-save editors emit "rename"; a short-delay existence check after a
 * rename tears the session down when the file was deleted. Dependencies are
 * resolved lazily so injected mocks stay mutable for tests.
 */
export async function startWatchSession(
  filePath: string,
  onChange: (changedPath: string) => void,
  dependencies: ExternalEditorsDependencies = {},
): Promise<void> {
  const defaults = createDefaultDependencies();
  const fileExists = (candidate: string) =>
    (dependencies.fileExists ?? defaults.fileExists)(candidate);
  const watch = (
    dir: string,
    handlers: {
      onEvent: (event: string, filename: string | null) => void;
      onError: (error: unknown) => void;
    },
  ) => (dependencies.watch ?? defaults.watch)(dir, handlers);
  const now = () => (dependencies.now ?? defaults.now)();

  if (!(await fileExists(filePath))) {
    throw new ExternalEditorError(
      "EXTERNAL_EDITOR_FILE_NOT_FOUND",
      `External editor watch target does not exist or is not a file: ${filePath}`,
    );
  }
  const existing = sessions.get(filePath);
  if (existing) {
    existing.onChange = onChange;
    return;
  }

  const directory = path.dirname(filePath);
  const baseName = path.basename(filePath);
  const session: WatchSession = {
    filePath,
    onChange,
    watcher: { close: () => {} },
    debounceTimer: null,
    deleteCheckTimer: null,
    lifetimeTimer: setTimeout(() => {
      closeSession(filePath);
    }, SESSION_MAX_LIFETIME_MS),
    createdAt: now(),
  };

  session.watcher = watch(directory, {
    onEvent: (event, filename) => {
      if (filename && filename !== baseName) return;
      if (event === "rename") {
        if (session.deleteCheckTimer) clearTimeout(session.deleteCheckTimer);
        session.deleteCheckTimer = setTimeout(() => {
          session.deleteCheckTimer = null;
          void fileExists(filePath)
            .then((exists) => {
              if (!exists && sessions.get(filePath) === session) {
                closeSession(filePath);
              }
            })
            .catch(() => {});
        }, DELETE_CHECK_DELAY_MS);
        return;
      }
      if (session.debounceTimer) clearTimeout(session.debounceTimer);
      session.debounceTimer = setTimeout(() => {
        session.debounceTimer = null;
        if (!sessions.has(filePath)) return;
        onChange(filePath);
      }, DEBOUNCE_MS);
    },
    onError: () => {
      closeSession(filePath);
    },
  });
  sessions.set(filePath, session);
  evictOverflowSessions();
}

/** Stop the watch session for a path; unknown paths are a safe no-op. */
export function stopWatchSession(filePath: string): void {
  closeSession(filePath);
}

/** Close every live watch session (used by tests and app shutdown). */
export function stopAllWatchSessions(): void {
  for (const filePath of Array.from(sessions.keys())) {
    closeSession(filePath);
  }
}
