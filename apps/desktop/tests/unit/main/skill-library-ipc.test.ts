import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();

vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase } from "@agentshub/db";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import type { SkillLibraryOperationResult } from "@agentshub/shared/types";

import { registerSkillLibraryHandlers } from "../../../src/main/ipc/skill/library-handlers";
import type { SkillLibraryValidationContextProvider } from "../../../src/main/services/skill-library-settings";

interface CapturedHandler {
  channel: string;
  invoke: (payload?: unknown) => Promise<unknown>;
}

function makeTmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function capturedHandlers(): Promise<Map<string, CapturedHandler["invoke"]>> {
  await vi.waitFor(() => {
    if (handleMock.mock.calls.length === 0) {
      throw new Error("no handlers registered");
    }
  });
  const map = new Map<string, CapturedHandler["invoke"]>();
  for (const [channel, handler] of handleMock.mock.calls) {
    // ipcMain.handle handlers receive (event, ...args); tests invoke without
    // an Electron event, so wrap with a stub event as the first argument.
    map.set(
      channel as string,
      ((payload?: unknown) =>
        (handler as CapturedHandler["invoke"])({}, payload)) as CapturedHandler["invoke"],
    );
  }
  return map;
}

describe("skill library IPC handlers", () => {
  let tmpRoot: string;
  let rawDb: Database.Database;
  let contextProvider: SkillLibraryValidationContextProvider;
  let libraryDir: string;

  beforeEach(() => {
    vi.resetModules();
    handleMock.mockReset();
    // Reset the initDatabase singleton so each test upgrades its own fresh
    // database file instead of silently reusing the first test's connection.
    closeDatabase();
    tmpRoot = makeTmpDir("skill-lib-ipc-");
    libraryDir = path.join(tmpRoot, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    rawDb = initDatabase(path.join(tmpRoot, "prompthub.db"));
    contextProvider = () => ({
      dataRoot: path.join(tmpRoot, "data-root"),
      platformSkillDirs: [],
    });
  });

  function writeSkillMd(relative: string, name: string): void {
    const skillDir = path.join(libraryDir, relative);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${name} skill\n---\n\nbody\n`,
    );
  }

  function settingsValue(key: string): unknown {
    const row = rawDb
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    if (!row) return undefined;
    return JSON.parse(row.value);
  }

async function setup() {
  const [{ registerSkillLibraryHandlers: register }] = await Promise.all([
    import("../../../src/main/ipc/skill/library-handlers"),
  ]);
  register({ db: rawDb, validationContextProvider: contextProvider });
  return capturedHandlers();
}

afterEach(() => {
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

  it("registers all five library channels", async () => {
    const handlers = await setup();
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_GET_ROOTS)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_REMOVE_ROOT)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_SET_DEFAULT_ROOT)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)).toBe(true);
  });

  it("rejects non-string and empty paths without persisting anything", async () => {
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;

    for (const bad of [undefined, 42, null, "", "   "]) {
      const result = (await add(bad)) as SkillLibraryOperationResult;
      expect(result.ok).toBe(false);
      expect(result).toMatchObject({ errorCode: "invalid-input" });
    }
    expect(settingsValue("skillLibraryRoots")).toBeUndefined();
  });

  it("rejects an unsafe path and keeps the stored list unchanged", async () => {
    writeSkillMd("seed", "seeded");
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;
    const getRoots = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_GET_ROOTS)!;

    const seeded = (await add(libraryDir)) as SkillLibraryOperationResult;
    expect(seeded.ok).toBe(true);
    const before = (await getRoots()) as { roots: unknown[] };
    expect(before.roots).toHaveLength(1);

    const result = (await add("relative/path")) as SkillLibraryOperationResult;
    expect(result).toMatchObject({ ok: false, errorCode: "relative-path" });

    const after = (await getRoots()) as { roots: unknown[] };
    expect(after.roots).toHaveLength(1);
  });

  it("adds a valid root, persists it, and rescans the library", async () => {
    writeSkillMd("alpha", "alpha-skill");
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;

    const result = (await add(libraryDir)) as SkillLibraryOperationResult;
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.roots).toHaveLength(1);
      expect(result.roots[0]?.path).toBe(libraryDir);
      expect(result.roots[0]?.id).toMatch(/^lib_/);
      expect(result.summary?.counts.entries).toBe(1);
      expect(result.summary?.counts.created).toBe(1);
    }
    const stored = settingsValue("skillLibraryRoots") as Array<{
      id: string;
      path: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.path).toBe(libraryDir);
  });

  it("rejects a root that overlaps a platform skills directory", async () => {
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;
    contextProvider = () => ({
      dataRoot: path.join(tmpRoot, "data-root"),
      platformSkillDirs: [libraryDir],
    });
    // Re-register with the new provider.
    handleMock.mockReset();
    const [{ registerSkillLibraryHandlers: register }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    register({ db: rawDb, validationContextProvider: contextProvider });
    const fresh = await capturedHandlers();
    const addFresh = fresh.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;

    const result = (await addFresh(libraryDir)) as SkillLibraryOperationResult;
    expect(result).toMatchObject({ ok: false, errorCode: "platform-conflict" });
  });

  it("removes a root, keeps its files, and marks its rows missing", async () => {
    writeSkillMd("bravo", "bravo-skill");
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;
    const remove = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_REMOVE_ROOT)!;

    const added = (await add(libraryDir)) as Extract<
      SkillLibraryOperationResult,
      { ok: true }
    >;
    const rootId = added.roots[0]!.id;

    const removed = (await remove(rootId)) as SkillLibraryOperationResult;
    expect(removed).toMatchObject({ ok: true });

    // Files are untouched.
    expect(
      fs.existsSync(path.join(libraryDir, "bravo", "SKILL.md")),
    ).toBe(true);
    // Stored list no longer contains the root.
    const stored = settingsValue("skillLibraryRoots") as unknown[];
    expect(stored).toHaveLength(0);
    // The index row is now missing.
    const row = rawDb
      .prepare("SELECT library_state FROM skills WHERE name = 'bravo-skill'")
      .get() as { library_state: string } | undefined;
    expect(row?.library_state).toBe("missing");
  });

  it("reorders roots when setting the default", async () => {
    const dirA = path.join(tmpRoot, "lib-a");
    const dirB = path.join(tmpRoot, "lib-b");
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;
    const setDefault = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_SET_DEFAULT_ROOT)!;

    const first = (await add(dirA)) as Extract<
      SkillLibraryOperationResult,
      { ok: true }
    >;
    const second = (await add(dirB)) as Extract<
      SkillLibraryOperationResult,
      { ok: true }
    >;
    expect(first.roots[0]?.path).toBe(dirA);

    const reordered = (await setDefault(
      second.roots[1]?.id ?? second.roots[0]?.id,
    )) as SkillLibraryOperationResult;
    expect(reordered.ok).toBe(true);
    if (reordered.ok) {
      expect(reordered.roots[0]?.path).toBe(dirB);
    }
    const stored = settingsValue("skillLibraryRoots") as Array<{ path: string }>;
    expect(stored[0]?.path).toBe(dirB);
  });

  it("rescans on demand and reports per-root status", async () => {
    writeSkillMd("charlie", "charlie-skill");
    const handlers = await setup();
    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;
    const rescan = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)!;
    await add(libraryDir);

    const result = (await rescan()) as SkillLibraryOperationResult;
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const summary = result.summary!;
    expect(summary.counts.entries).toBe(1);
    expect(summary.byRoot[0]?.status).toBe("ok");
  });
});
