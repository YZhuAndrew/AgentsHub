import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();

vi.mock("electron", () => ({
  ipcMain: { handle: handleMock },
}));

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase } from "@agentshub/db";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import { CanonicalSkillDB, configureRuntimePaths, resetRuntimePaths, getRuntimeStorageContext } from "@agentshub/core";

let setAccess: (a: unknown) => void = () => {};

async function capturedHandlers(): Promise<Map<string, (payload?: unknown) => Promise<unknown>>> {
  const map = new Map();
  for (const [channel, handler] of handleMock.mock.calls) {
    map.set(
      channel as string,
      (payload?: unknown) => (handler as (e: unknown, p?: unknown) => Promise<unknown>)(Object.create(null), payload),
    );
  }
  return map;
}

describe("skill library roundtrip (integration)", () => {
  let root: string;
  let libraryDir: string;
  let rawDb: Database.Database;
  let handlers: Map<string, (payload?: unknown) => Promise<unknown>>;

  beforeEach(async () => {
    vi.resetModules();
    handleMock.mockReset();
    closeDatabase();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-roundtrip-"));
    // Hard isolation: without a runtime-path override the canonical layer
    // resolves authority against the developer's real data root. Pin the
    // process to the temp root and assert it before anything runs.
    // 硬隔离：不覆盖运行期路径时，canonical 层会以开发者真实数据根解析
    // 权威。把进程钉在临时根上，并在任何操作前断言。
    configureRuntimePaths({ userDataPath: root });
    libraryDir = path.join(root, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    rawDb = initDatabase(path.join(root, "prompthub.db"));

    const [{ registerSkillLibraryHandlers }, { setSkillLibraryDbAccessor }] =
      await Promise.all([
        import("../../../src/main/ipc/skill/library-handlers"),
        import("../../../src/main/services/skill-library-resolve"),
      ]);
    setAccess = setSkillLibraryDbAccessor;
    setSkillLibraryDbAccessor(() => rawDb);
    registerSkillLibraryHandlers({ db: rawDb });
    handlers = await capturedHandlers();

    const add = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT)!;
    const added = (await add(libraryDir)) as {
      ok: boolean;
    };
    expect(added.ok).toBe(true);
    const ctx = getRuntimeStorageContext();
    expect(ctx.dataPath.startsWith(root)).toBe(true);
    // Activate the library the way the M7 migration will: roots present AND
    // migration completed. Without the state flag the canonical paths stay
    // in charge by design.
    // 按 M7 迁移完成后的方式激活库：有目录且迁移状态为已完成。缺状态标志
    // 时 canonical 路径按设计仍在负责。
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
  });

  afterEach(() => {
    setAccess(null as never);
    closeDatabase();
    resetRuntimePaths();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeSkillMd(relative: string, body: string): void {
    const dir = path.join(libraryDir, relative);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "SKILL.md"),
      `---\nname: ${relative}\ndescription: ${relative}\n---\n\n${body}\n`,
    );
  }

  it("edits through the app write the file and the projection follows", async () => {
    writeSkillMd("editor", "# original\n");
    const rescan = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)!;
    await rescan();

    const skillDb = new CanonicalSkillDB(rawDb);
    const skill = skillDb.getByName("editor");
    expect(skill).not.toBeNull();

    // The canonical publication path must stay silent: no bundle, no
    // workspace projection, ever, for library-bound skills.
    // canonical 发布路径必须保持沉默：绑定技能永远不产生 bundle 与工作区。
    expect(fs.existsSync(path.join(root, "data", "skills"))).toBe(false);

    fs.writeFileSync(
      path.join(libraryDir, "editor", "SKILL.md"),
      "---\nname: editor\ndescription: editor\n---\n\n# edited in app\n",
    );
    const updated = skillDb.update(skill!.id, { description: "editor" });
    expect(updated?.description).toBe("editor");
    expect(skillDb.getById(skill!.id)?.content).toContain("# edited in app");
    expect(fs.existsSync(path.join(root, "cache", "skill-workspaces"))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(root, "data", "skills"))).toBe(false);
  });

  it("focus refresh surfaces external edits without duplicating rows", async () => {
    writeSkillMd("external", "# before\n");
    await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)!();
    const skillDb = new CanonicalSkillDB(rawDb);
    const original = skillDb.getByName("external");
    expect(original).not.toBeNull();

    fs.writeFileSync(
      path.join(libraryDir, "external", "SKILL.md"),
      "---\nname: external\ndescription: external\n---\n\n# edited outside\n",
    );
    const result = (await handlers.get(
      IPC_CHANNELS.SKILL_LIBRARY_FOCUS_REFRESH,
    )!()) as {
      ok: boolean;
      summary?: { counts: { entries: number; created: number; moved: number } };
    };
    expect(result.ok).toBe(true);
    expect(result.summary?.counts.entries).toBe(1);
    expect(result.summary?.counts.created).toBe(0);
    expect(result.summary?.counts.moved).toBe(0);
    expect(skillDb.getById(original!.id)?.content).toContain(
      "# edited outside",
    );
  });

  it("inherits identity when a directory moves to another library root", async () => {
    writeSkillMd("traveler", "# traveler\n");
    await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)!();
    const skillDb = new CanonicalSkillDB(rawDb);
    const original = skillDb.getByName("traveler");
    expect(original).not.toBeNull();

    const otherDir = path.join(root, "library-two");
    fs.mkdirSync(otherDir, { recursive: true });
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([
          { id: "lib_1", path: libraryDir, addedAt: "" },
          { id: "lib_2", path: otherDir, addedAt: "" },
        ]),
      );

    fs.renameSync(
      path.join(libraryDir, "traveler"),
      path.join(otherDir, "arrived"),
    );
    const result = (await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)!()) as {
      ok: boolean;
      summary?: { counts: { moved: number; created: number } };
    };
    expect(result.ok).toBe(true);
    expect(result.summary?.counts.moved).toBe(1);
    expect(result.summary?.counts.created).toBe(0);

    const moved = rawDb
      .prepare("SELECT id, library_root_id, library_path FROM skills WHERE id = ?")
      .get(original!.id) as {
      library_root_id: string;
      library_path: string;
    };
    expect(moved.library_root_id).not.toBe("lib_1");
    expect(moved.library_path).toBe("arrived");

    // The moved directory itself is untouched by reconciliation.
    expect(
      fs.readFileSync(path.join(otherDir, "arrived", "SKILL.md"), "utf8"),
    ).toContain("# traveler");
  });

  it("removing a root keeps its files and marks its rows missing", async () => {
    writeSkillMd("kept", "# kept\n");
    await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RESCAN)!();
    const skillDb = new CanonicalSkillDB(rawDb);
    const skill = skillDb.getByName("kept");
    expect(skill).not.toBeNull();

    const remove = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_REMOVE_ROOT)!;
    const rootsBefore = (await handlers.get(
      IPC_CHANNELS.SKILL_LIBRARY_GET_ROOTS,
    )!()) as { roots: Array<{ id: string }> };
    const removed = (await remove(rootsBefore.roots[0]!.id)) as { ok: boolean };
    expect(removed.ok).toBe(true);

    expect(
      fs.existsSync(path.join(libraryDir, "kept", "SKILL.md")),
    ).toBe(true);
    expect(
      skillDb.getById(skill!.id)?.library_state,
    ).toBe("missing");
  });
});
