import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.hoisted(() => vi.fn());

vi.mock("electron", () => ({
  ipcMain: { handle: handleMock },
}));

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase, SkillLibraryDB } from "@agentshub/db";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";


describe("distribution same-name mutex", () => {
  let registerSkillPlatformHandlers: typeof import("../../../src/main/ipc/skill/platform-handlers")["registerSkillPlatformHandlers"];
  let resolveModule: typeof import("../../../src/main/services/skill-library-resolve");
  let coreModule: typeof import("@agentshub/core");
  let root: string;
  let rawDb: Database.Database;

  beforeEach(async () => {
    vi.resetModules();
    handleMock.mockReset();
    closeDatabase();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-name-mutex-"));
    rawDb = initDatabase(path.join(root, "prompthub.db"));
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_m", path: root, addedAt: "" }]),
      );
    const libraryDb = new SkillLibraryDB(rawDb);
    libraryDb.insertLibraryRow({
      id: "aaaa1111-1111-4111-8111-111111111111",
      name: "twin",
      library_root_id: "lib_m",
      library_path: "a/twin",
      library_state: "active",
    });
    libraryDb.insertLibraryRow({
      id: "bbbb2222-2222-4222-8222-222222222222",
      name: "twin",
      library_root_id: "lib_m",
      library_path: "b/twin",
      library_state: "active",
    });
    ;[{ registerSkillPlatformHandlers }, resolveModule, coreModule] =
      await Promise.all([
        import("../../../src/main/ipc/skill/platform-handlers"),
        import("../../../src/main/services/skill-library-resolve"),
        import("@agentshub/core"),
      ]);
    resolveModule.setSkillLibraryDbAccessor(() => rawDb);
    registerSkillPlatformHandlers({
      db: new coreModule.CanonicalSkillDB(rawDb),
    });
  });

  afterEach(() => {
    resolveModule.setSkillLibraryDbAccessor(null);
    closeDatabase();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function handlerFor(channel: string): (...args: unknown[]) => Promise<unknown> {
    const entry = handleMock.mock.calls.find(([name]) => name === channel);
    expect(entry).toBeDefined();
    return (...args: unknown[]) =>
      (entry![1] as (...a: unknown[]) => Promise<unknown>)(
        Object.create(null),
        ...args,
      );
  }

  it("rejects distributing one of several enabled same-name skills", async () => {
    await expect(
      coreModule.assertNoSameNameConflict(
        resolveModule.getSkillLibraryDb()!,
        "aaaa1111-1111-4111-8111-111111111111",
        "twin",
      ),
    ).rejects.toThrow(/NAME_CONFLICT/);
    const install = handlerFor(IPC_CHANNELS.SKILL_INSTALL_MD_SYMLINK);
    await expect(
      install(
        "aaaa1111-1111-4111-8111-111111111111",
        "# twin",
        "codex",
      ),
    ).rejects.toThrow(/NAME_CONFLICT/);
  });

  it("distributes once the siblings are disabled", async () => {
    rawDb
      .prepare("UPDATE skills SET library_disabled = 1 WHERE id = ?")
      .run("bbbb2222-2222-4222-8222-222222222222");
    const install = handlerFor(IPC_CHANNELS.SKILL_INSTALL_MD_SYMLINK);
    // The mutex passes; the distribution itself is the install-flow's job
    // (success path is covered elsewhere). We only assert no NAME_CONFLICT.
    await expect(
      install("aaaa1111-1111-4111-8111-111111111111", "# twin", "codex"),
    ).resolves.not.toHaveProperty("reviewRequired");
  });
});
