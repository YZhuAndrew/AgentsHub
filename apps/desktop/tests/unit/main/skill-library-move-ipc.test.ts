/**
 * @vitest-environment node
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();

vi.mock("electron", () => ({
  ipcMain: { handle: handleMock },
}));

import type { Database } from "@agentshub/db";
import { SkillLibraryDB, closeDatabase, initDatabase } from "@agentshub/db";
import { configureRuntimePaths } from "@agentshub/core";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";

import { registerSkillLibraryHandlers } from "../../../src/main/ipc/skill/library-handlers";

let tmpRoot: string;
let db: Database.Database;
let sourceRoot: string;
let targetRoot: string;

beforeEach(() => {
  vi.resetModules();
  handleMock.mockReset();
  closeDatabase();
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-move-ipc-"));
  configureRuntimePaths({ userDataPath: tmpRoot });
  fs.mkdirSync(path.join(tmpRoot, "data"), { recursive: true });
  db = initDatabase(path.join(tmpRoot, "data", "prompthub.db"));
  sourceRoot = path.join(tmpRoot, "library-a");
  targetRoot = path.join(tmpRoot, "library-b");
  fs.mkdirSync(sourceRoot, { recursive: true });
  fs.mkdirSync(targetRoot, { recursive: true });
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryRoots', ?)",
    JSON.stringify([
      { id: "root-a", path: sourceRoot, addedAt: new Date().toISOString() },
      { id: "root-b", path: targetRoot, addedAt: new Date().toISOString() },
    ]),
  );
  const skillDir = path.join(sourceRoot, "writer");
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), "# writer\n");
  new SkillLibraryDB(db).insertLibraryRow({
    id: "skill-1",
    name: "writer",
    library_root_id: "root-a",
    library_path: "writer",
    repo_kind: "plain",
    library_state: "active",
    local_repo_path: skillDir,
  });
});

afterEach(() => {
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

async function capturedHandlers(): Promise<
  Map<string, (payload?: unknown) => Promise<unknown>>
> {
  await vi.waitFor(() => {
    if (handleMock.mock.calls.length === 0) {
      throw new Error("no handlers registered");
    }
  });
  const map = new Map();
  for (const [channel, handler] of handleMock.mock.calls) {
    map.set(
      channel as string,
      (payload?: unknown) =>
        (handler as (event: unknown, payload?: unknown) => Promise<unknown>)(
          {},
          payload,
        ),
    );
  }
  return map;
}

describe("skill library move IPC", () => {
  it("registers the preview and move channels", async () => {
    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({ db });
    const handlers = await capturedHandlers();
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_PREVIEW_MOVE)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_LIBRARY_MOVE)).toBe(true);
  });

  it("rejects invalid payloads", async () => {
    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({ db });
    const handlers = await capturedHandlers();
    const move = handlers.get(IPC_CHANNELS.SKILL_LIBRARY_MOVE)!;
    await expect(move({})).resolves.toMatchObject({ ok: false });
    await expect(move({ skillId: "", targetRootId: "root-b" })).resolves
      .toMatchObject({ ok: false });
    await expect(
      move({ skillId: "skill-1", targetRootId: "" }),
    ).resolves.toMatchObject({ ok: false });
  });

  it("previews and moves the skill, rebinding the platform link at once", async () => {
    // A platform link pointing at the source location (like a real agent
    // dir); the move must leave it pointing at the new location.
    // 指向源位置的平台软链；移动后必须指向新位置。
    const platformSkills = path.join(tmpRoot, "platform-skills");
    fs.mkdirSync(platformSkills, { recursive: true });
    const linkPath = path.join(platformSkills, "writer");
    fs.symlinkSync(path.join(sourceRoot, "writer"), linkPath, "dir");

    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({
      db,
      moveDeps: {
        platformSkillDirs: [platformSkills],
        managedSkillsRoot: path.join(tmpRoot, "data", "skills"),
        canonicalWorkspaceRoot: path.join(tmpRoot, "cache", "skill-workspaces"),
      },
    });
    const handlers = await capturedHandlers();

    const preview = (await handlers.get(
      IPC_CHANNELS.SKILL_LIBRARY_PREVIEW_MOVE!,
    )({ skillId: "skill-1", targetRootId: "root-b" })) as {
      ok: boolean;
      preview?: { targetPath: string; affectedSkillNames: string[] };
    };
    expect(preview.ok).toBe(true);
    expect(preview.preview?.affectedSkillNames).toEqual(["writer"]);
    expect(preview.preview?.targetPath).toBe(path.join(targetRoot, "writer"));

    const moved = (await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_MOVE!)({
      skillId: "skill-1",
      targetRootId: "root-b",
    })) as {
      ok: boolean;
      result?: { status: string; affectedSkillIds: string[] };
    };
    expect(moved.ok).toBe(true);
    expect(moved.result?.status).toBe("moved");
    // 移动后软链立即指向新位置。
    expect(fs.readlinkSync(linkPath)).toBe(path.join(targetRoot, "writer"));
    expect(fs.existsSync(path.join(targetRoot, "writer", "SKILL.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(sourceRoot, "writer"))).toBe(false);
  });

  it("reports TARGET_CONFLICT as a structured result", async () => {
    fs.mkdirSync(path.join(targetRoot, "writer"), { recursive: true });
    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({ db });
    const handlers = await capturedHandlers();
    const moved = (await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_MOVE!)({
      skillId: "skill-1",
      targetRootId: "root-b",
    })) as { ok: boolean; errorCode?: string };
    expect(moved.ok).toBe(false);
    expect(moved.errorCode).toBe("TARGET_CONFLICT");
  });
});
