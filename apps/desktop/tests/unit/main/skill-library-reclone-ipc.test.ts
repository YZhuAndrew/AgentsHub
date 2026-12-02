/**
 * @vitest-environment node
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();

vi.mock("electron", () => ({
  ipcMain: { handle: handleMock },
}));

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase } from "@agentshub/db";
import { configureRuntimePaths } from "@agentshub/core";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";

import { registerSkillLibraryHandlers } from "../../../src/main/ipc/skill/library-handlers";

let tmpRoot: string;
let db: Database.Database;
let libraryRoot: string;
let remoteBare: string;

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

beforeEach(() => {
  vi.resetModules();
  handleMock.mockReset();
  closeDatabase();
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-reclone-ipc-"));
  configureRuntimePaths({ userDataPath: tmpRoot });
  fs.mkdirSync(path.join(tmpRoot, "data"), { recursive: true });
  db = initDatabase(path.join(tmpRoot, "data", "prompthub.db"));
  libraryRoot = path.join(tmpRoot, "library");
  fs.mkdirSync(libraryRoot, { recursive: true });
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryRoots', ?)",
    JSON.stringify([
      { id: "root-a", path: libraryRoot, addedAt: new Date().toISOString() },
    ]),
  );
  // Seed a git remote and a restored missing row pointing at it.
  // 预置 git 远端与指向它的恢复缺失行。
  remoteBare = path.join(tmpRoot, "writer.git");
  run(tmpRoot, ["init", "--bare", "-b", "main", remoteBare]);
  const work = path.join(tmpRoot, "seed-writer");
  fs.mkdirSync(work, { recursive: true });
  run(work, ["init", "-b", "main"]);
  fs.writeFileSync(
    path.join(work, "SKILL.md"),
    "---\nname: writer\ndescription: w\n---\n\nbody\n",
  );
  run(work, ["add", "."]);
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "s"]);
  run(work, ["remote", "add", "origin", remoteBare]);
  run(work, ["push", "-q", "origin", "main"]);
  db.run(
    `INSERT INTO skills (
       id, name, protocol_type, is_favorite, tags, created_at, updated_at,
       library_state, library_root_id, library_path, repo_kind, repo_path,
       source_url
     ) VALUES (
       'skill-1', 'writer', 'skill', 0, '[]', 1, 1,
       'missing', NULL, 'writer', 'git', 'writer', ?
     )`,
    [remoteBare],
  );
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

async function reclone(
  payload?: unknown,
): Promise<{
  ok: boolean;
  result?: { status: string; libraryPath?: string };
  errorCode?: string;
}> {
  const handlers = await capturedHandlers();
  return (await handlers.get(IPC_CHANNELS.SKILL_LIBRARY_RECLONE!)(
    payload,
  )) as never;
}

describe("skill library reclone IPC", () => {
  it("registers the reclone channel and rejects invalid payloads", async () => {
    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({ db });
    expect(
      handleMock.mock.calls.some(
        ([channel]) => channel === IPC_CHANNELS.SKILL_LIBRARY_RECLONE,
      ),
    ).toBe(true);

    await expect(reclone({})).resolves.toMatchObject({
      ok: false,
      errorCode: "invalid-request",
    });
    await expect(
      reclone({ skillId: "skill-1", targetRootId: 42 }),
    ).resolves.toMatchObject({ ok: false, errorCode: "invalid-request" });
  });

  it("reclones into the chosen root and rebinds the restored row", async () => {
    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({ db });

    const response = await reclone({
      skillId: "skill-1",
      targetRootId: "root-a",
    });
    expect(response.ok).toBe(true);
    expect(response.result?.status).toBe("rebound");
    expect(response.result?.libraryPath).toBe("writer");
    expect(
      fs.existsSync(path.join(libraryRoot, "writer", ".git")),
    ).toBe(true);
    const row = db
      .prepare(
        `SELECT library_root_id, library_state, local_repo_path FROM skills
         WHERE id = 'skill-1'`,
      )
      .get() as Record<string, unknown>;
    expect(row).toMatchObject({
      library_root_id: "root-a",
      library_state: "active",
      local_repo_path: path.join(libraryRoot, "writer"),
    });
  });

  it("refuses without touching a foreign same-name directory", async () => {
    const foreign = path.join(libraryRoot, "writer");
    fs.mkdirSync(foreign, { recursive: true });
    fs.writeFileSync(
      path.join(foreign, "SKILL.md"),
      "---\nname: writer\ndescription: foreign\n---\n",
    );
    vi.resetModules();
    const [{ registerSkillLibraryHandlers }] = await Promise.all([
      import("../../../src/main/ipc/skill/library-handlers"),
    ]);
    registerSkillLibraryHandlers({ db });

    const response = await reclone({
      skillId: "skill-1",
      targetRootId: "root-a",
    });
    expect(response.ok).toBe(false);
    expect(response.errorCode).toBe("target-conflict");
    // Foreign directory untouched, row still missing.
    // 异源目录未动，行仍为缺失。
    expect(
      fs.readFileSync(path.join(foreign, "SKILL.md"), "utf8"),
    ).toContain("foreign");
    const row = db
      .prepare(`SELECT library_state FROM skills WHERE id = 'skill-1'`)
      .get() as { library_state: string };
    expect(row.library_state).toBe("missing");
  });
});
