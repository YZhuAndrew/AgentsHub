import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  EXTERNAL_EDITOR_CATALOG,
  listInstalledEditors,
  openFileWithEditor,
  startWatchSession,
  stopAllWatchSessions,
  stopWatchSession,
  type ExternalEditorsDependencies,
} from "../../../src/main/services/external-editors";

interface FakeWatcher {
  close: ReturnType<typeof vi.fn>;
  emit: (event: string, filename?: string) => void;
  configure: (options: { persistent?: boolean }) => void;
}

function createDeps(
  overrides: Partial<ExternalEditorsDependencies> = {},
): ExternalEditorsDependencies & { watchers: FakeWatcher[] } {
  const watchers: FakeWatcher[] = [];
  return {
    watchers,
    platform: "darwin",
    homedir: "/home/test",
    fileExists: vi.fn(
      async (candidate: string) => !candidate.endsWith("missing.md"),
    ),
    appBundleExists: vi.fn(async (candidate: string) =>
      candidate.startsWith("/Applications/Typora"),
    ),
    commandExists: vi.fn(async (command: string) => command === "code"),
    execOpen: vi.fn(async () => {}),
    watch: vi.fn(
      (
        _dir: string,
        handlers: {
          onEvent: (event: string, filename: string | null) => void;
          onError: (error: unknown) => void;
        },
      ) => {
        const close = vi.fn();
        const fake: FakeWatcher = {
          close,
          configure: vi.fn(),
          emit: () => {},
        };
        watchers.push(fake);
        fake.emit = (event: string, filename?: string) =>
          handlers.onEvent(event, filename ?? null);
        return { close };
      },
    ),
    now: () => Date.now(),
    ...overrides,
  };
}

beforeEach(() => {
  stopAllWatchSessions();
  vi.useRealTimers();
});

describe("EXTERNAL_EDITOR_CATALOG", () => {
  it("contains the common macOS editors with unique ids", () => {
    const ids = EXTERNAL_EDITOR_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const expected of ["vscode", "zed", "typora", "obsidian", "sublime"]) {
      expect(ids).toContain(expected);
    }
  });
});

describe("listInstalledEditors", () => {
  it("returns only editors whose app bundle exists under /Applications or ~/Applications", async () => {
    const deps = createDeps();
    const installed = await listInstalledEditors(deps);
    const ids = installed.map((editor) => editor.id);
    expect(ids).toContain("typora");
    expect(ids).not.toContain("vscode");
  });

  it("detects editors via PATH commands on windows and linux", async () => {
    const winDeps = createDeps({ platform: "win32" });
    const winInstalled = await listInstalledEditors(winDeps);
    expect(winInstalled.map((editor) => editor.id)).toEqual(["vscode"]);

    const linuxDeps = createDeps({ platform: "linux" });
    const linuxInstalled = await listInstalledEditors(linuxDeps);
    expect(linuxInstalled.map((editor) => editor.id)).toEqual(["vscode"]);
  });
});

describe("openFileWithEditor", () => {
  it("opens with the catalog app name on macOS and reports the watch path", async () => {
    const deps = createDeps();
    const result = await openFileWithEditor(
      { editorId: "typora", filePath: "/repo/skills/writer/file.md" },
      deps,
    );
    expect(result).toEqual({
      opened: true,
      watchPath: "/repo/skills/writer/file.md",
    });
    expect(deps.execOpen).toHaveBeenCalledWith([
      "-a",
      "Typora",
      "/repo/skills/writer/file.md",
    ]);
  });

  it("opens with an app path chosen via the system dialog", async () => {
    const deps = createDeps();
    await openFileWithEditor(
      { appPath: "/Applications/Custom.app", filePath: "/repo/file.md" },
      deps,
    );
    expect(deps.execOpen).toHaveBeenCalledWith([
      "-a",
      "/Applications/Custom.app",
      "/repo/file.md",
    ]);
  });

  it("spawns the platform executable on windows and linux", async () => {
    const deps = createDeps({ platform: "linux" });
    await openFileWithEditor(
      { editorId: "vscode", filePath: "/repo/file.md" },
      deps,
    );
    expect(deps.execOpen).toHaveBeenCalledWith(["code", "/repo/file.md"]);
  });

  it("rejects an unknown editor id", async () => {
    const deps = createDeps();
    await expect(
      openFileWithEditor(
        { editorId: "ghost", filePath: "/repo/file.md" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "EXTERNAL_EDITOR_UNKNOWN" });
  });

  it("rejects when the file does not exist", async () => {
    const deps = createDeps();
    await expect(
      openFileWithEditor(
        { editorId: "typora", filePath: "/repo/missing.md" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "EXTERNAL_EDITOR_FILE_NOT_FOUND" });
  });

  it("surfaces launch failures", async () => {
    const deps = createDeps({
      execOpen: vi.fn(async () => {
        throw new Error("LaunchApplication failed");
      }),
    });
    await expect(
      openFileWithEditor(
        { editorId: "typora", filePath: "/repo/file.md" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "EXTERNAL_EDITOR_LAUNCH_FAILED" });
  });
});

describe("watch sessions", () => {
  it("debounces rapid file events into one callback for the opened path", async () => {
    vi.useFakeTimers();
    const deps = createDeps();
    const onChange = vi.fn();
    await startWatchSession("/repo/file.md", onChange, deps);
    const watcher = deps.watchers[0];
    watcher.emit("change", "file.md");
    watcher.emit("change", "file.md");
    watcher.emit("change", "file.md");
    await vi.advanceTimersByTimeAsync(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("/repo/file.md");
  });

  it("ignores events for other files in the same directory", async () => {
    vi.useFakeTimers();
    const deps = createDeps();
    const onChange = vi.fn();
    await startWatchSession("/repo/file.md", onChange, deps);
    deps.watchers[0].emit("change", "other.md");
    await vi.advanceTimersByTimeAsync(500);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("dedupes sessions per path and stops on request", async () => {
    vi.useFakeTimers();
    const deps = createDeps();
    await startWatchSession("/repo/file.md", vi.fn(), deps);
    await startWatchSession("/repo/file.md", vi.fn(), deps);
    expect(deps.watch).toHaveBeenCalledTimes(1);
    stopWatchSession("/repo/file.md");
    expect(deps.watchers[0].close).toHaveBeenCalled();
    // Stopping again is a safe no-op.
    stopWatchSession("/repo/file.md");
  });

  it("rejects starting a session for a missing file", async () => {
    const deps = createDeps();
    await expect(
      startWatchSession("/repo/missing.md", vi.fn(), deps),
    ).rejects.toMatchObject({ code: "EXTERNAL_EDITOR_FILE_NOT_FOUND" });
    expect(deps.watch).not.toHaveBeenCalled();
  });

  it("evicts the oldest session beyond the cap", async () => {
    let clock = 0;
    const deps = createDeps({ now: () => (clock += 10) });
    for (let index = 0; index < 9; index += 1) {
      await startWatchSession(`/repo/file-${index}.md`, vi.fn(), deps);
    }
    // 9 sessions requested; the oldest (file-0) must have been evicted.
    expect(deps.watch).toHaveBeenCalledTimes(9);
    expect(deps.watchers[0].close).toHaveBeenCalled();
    expect(deps.watchers[8].close).not.toHaveBeenCalled();
  });

  it("cleans up the session when the file is deleted", async () => {
    vi.useFakeTimers();
    const deps = createDeps();
    const onChange = vi.fn();
    await startWatchSession("/repo/file.md", onChange, deps);
    // Simulate deletion: watcher emits rename and the file no longer exists.
    deps.fileExists = vi.fn(async () => false);
    deps.watchers[0].emit("rename", "file.md");
    await vi.advanceTimersByTimeAsync(50);
    expect(deps.watchers[0].close).toHaveBeenCalled();
  });

  it("closes a session when it exceeds its maximum lifetime", async () => {
    vi.useFakeTimers();
    const deps = createDeps();
    await startWatchSession("/repo/file.md", vi.fn(), deps);
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000 + 1000);
    expect(deps.watchers[0].close).toHaveBeenCalled();
    stopAllWatchSessions();
  });
});
