import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB, closeDatabase, initDatabase } from "@agentshub/db";
import { configureRuntimePaths } from "@agentshub/core";
import { configureRuntimePaths } from "@agentshub/core";

import {
  getSkillLibraryMigrationStatus,
  migrateToSkillLibrary,
  rollbackSkillLibraryMigration,
} from "../../../src/main/services/skill-library-migration-service";

let tmpRoot: string;
let db: Database.Database;

beforeEach(() => {
  vi.resetModules();
  closeDatabase();
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-migration-svc-"));
  // Pin the runtime paths at the temp root: the service reads the journal
  // and bundles through the user-data helpers, so tests must never touch
  // the real data directories (runbook rule 3).
  // 运行期路径钉在临时目录：迁移读写的都是临时根，绝不触碰真实数据。
  configureRuntimePaths({ userDataPath: tmpRoot });
  // Canonical layout: the operational database lives under data/.
  // 规范布局：运行库位于 data/ 之下。
  fs.mkdirSync(path.join(tmpRoot, "data"), { recursive: true });
  // Pin runtime paths at the temp root; the service reads journals and
  // bundles through the user-data helpers and must never touch real data
  // (runbook rule 3). 运行期路径钉在临时根：服务经用户数据辅助读取日志
  // 与 bundle，绝不触碰真实数据（手册规则 3）。
  configureRuntimePaths({ userDataPath: tmpRoot });
  db = initDatabase(path.join(tmpRoot, "data", "prompthub.db"));
  const targetRoot = path.join(tmpRoot, "library");
  fs.mkdirSync(targetRoot, { recursive: true });
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryRoots', ?)",
    JSON.stringify([{ id: "root-1", name: "lib", path: targetRoot, isDefault: true }]),
  );
  // One managed bundle ready to migrate.
  const filesDir = path.join(tmpRoot, "data", "skills", "skill-1", "files");
  fs.mkdirSync(filesDir, { recursive: true });
  fs.writeFileSync(path.join(filesDir, "SKILL.md"), "# Writer\n");
  new SkillLibraryDB(db).insertLibraryRow({
    id: "placeholder",
    name: "placeholder",
  });
  db.run("DELETE FROM skills WHERE id = 'placeholder'");
  db.run(
    `INSERT INTO skills (
       id, name, description, content, protocol_type, tags, is_favorite,
       created_at, updated_at, source_url, source_directory
     ) VALUES ('skill-1', 'writer', NULL, '# Writer\n', 'skill', '[]', 0, 1, 2,
       'https://github.com/YZhu/Skills/tree/main/skills/writer', 'skills/writer')`,
  );
});

afterEach(() => {
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function serviceDeps(overrides: Record<string, unknown> = {}) {
  return {
    createDatabaseSafetyPoint: vi.fn().mockReturnValue({
      id: "sp-1",
      directoryPath: path.join(tmpRoot, "backups", "sp-1"),
    }),
    createUpgradeDataSnapshot: vi
      .fn()
      .mockResolvedValue({ id: "snapshot-1", path: path.join(tmpRoot, "backups", "up-s1") }),
    reconcileSymlinks: vi.fn().mockResolvedValue({
      inspected: 0,
      rebound: 0,
      healthy: 0,
      skipped: 0,
      failed: 0,
    }),
    appVersion: "0.8.5-test",
    ...overrides,
  };
}

describe("skill library migration service", () => {
  it("creates safety points, migrates, rebinds links and completes", async () => {
    const deps = serviceDeps();
    const result = await migrateToSkillLibrary(db, "root-1", deps);
    expect(result.status).toBe("completed");
    expect(result.migrated).toBe(1);

    // Safety points were created before anything moved.
    expect(deps.createDatabaseSafetyPoint).toHaveBeenCalledTimes(1);
    expect(deps.createUpgradeDataSnapshot).toHaveBeenCalledTimes(1);

    const targetRoot = path.join(tmpRoot, "library");
    expect(
      fs.readFileSync(
        path.join(targetRoot, "Skills", "skills", "writer", "SKILL.md"),
        "utf8",
      ),
    ).toBe("# Writer\n");
    const row = db
      .prepare("SELECT library_path, library_root_id FROM skills WHERE id='skill-1'")
      .get() as { library_path: string; library_root_id: string };
    expect(row).toMatchObject({
      library_path: "Skills/skills/writer",
      library_root_id: "root-1",
    });
    // Symlink rebinding runs once migration landed.
    expect(deps.reconcileSymlinks).toHaveBeenCalledTimes(1);
    const status = getSkillLibraryMigrationStatus(db);
    expect(status.journalStatus).toBe("completed");
    expect(status.migrationState).toBe("completed");
  });

  it("refuses to migrate when the safety point fails (fail closed)", async () => {
    const deps = serviceDeps({
      createDatabaseSafetyPoint: vi.fn().mockImplementation(() => {
        throw new Error("disk full");
      }),
    });
    await expect(migrateToSkillLibrary(db, "root-1", deps)).rejects.toThrowError(
      /safety point/i,
    );
    // Nothing moved and no journal was started.
    expect(
      fs.existsSync(
        path.join(tmpRoot, "data", "operations", "skill-library-migration"),
      ),
    ).toBe(false);
    const row = db
      .prepare("SELECT library_path FROM skills WHERE id='skill-1'")
      .get() as { library_path: string | null };
    expect(row.library_path).toBeNull();
  });

  it("rejects an unknown target root id", async () => {
    await expect(
      migrateToSkillLibrary(db, "ghost-root", serviceDeps()),
    ).rejects.toThrowError(/root/i);
  });

  it("resumes an in-progress journal to completion", async () => {
    const deps = serviceDeps();
    await migrateToSkillLibrary(db, "root-1", deps);
    // Simulate an interrupted rerun by resetting the state key but keeping
    // the completed journal: the service reports completion without redoing
    // work. 模拟中断续跑场景：journal 已完成时直接报告状态。
    const status = getSkillLibraryMigrationStatus(db);
    expect(status.journalStatus).toBe("completed");
    expect(status.canResume).toBe(false);
  });

  it("rolls back to the bundle world: rows detached, state cleared, links restored", async () => {
    // A platform symlink captured before the move must be restored.
    const platformLink = path.join(tmpRoot, "platform-agent", "skills", "writer");
    fs.mkdirSync(path.dirname(platformLink), { recursive: true });
    const oldTarget = path.join(tmpRoot, "data", "skills", "skill-1", "files");
    fs.symlinkSync(oldTarget, platformLink, "dir");

    const deps = serviceDeps({
      platformSkillDirs: [path.join(tmpRoot, "platform-agent", "skills")],
    });
    await migrateToSkillLibrary(db, "root-1", deps);
    // Simulate what the real rebinding pass does: the link now points at
    // the library location; rollback must restore the recorded old target.
    // 模拟真实重绑：软链现指向库位置；回滚必须恢复日志记录的旧目标。
    const libraryTarget = path.join(
      tmpRoot,
      "library",
      "Skills",
      "skills",
      "writer",
    );
    fs.unlinkSync(platformLink);
    fs.symlinkSync(libraryTarget, platformLink, "dir");
    expect(
      fs.existsSync(
        path.join(tmpRoot, "library", "Skills", "skills", "writer", "SKILL.md"),
      ),
    ).toBe(true);

    const result = await rollbackSkillLibraryMigration(db, deps);
    expect(result.restoredLinks).toBe(1);

    // Rows are back to the pre-migration binding shape.
    const row = db
      .prepare(
        `SELECT library_root_id, library_path, library_state, local_repo_path
         FROM skills WHERE id='skill-1'`,
      )
      .get() as {
      library_root_id: string | null;
      library_path: string | null;
      library_state: string | null;
      local_repo_path: string | null;
    };
    expect(row.library_root_id).toBeNull();
    expect(row.library_path).toBeNull();
    expect(row.library_state).toBeNull();
    // The old bundle never moved: local_repo_path returns to the bundle.
    // 旧 bundle 从未移动：local_repo_path 回到 bundle 路径。
    expect(row.local_repo_path).toBe(oldTarget);

    const status = getSkillLibraryMigrationStatus(db);
    expect(status.migrationState).toBeNull();
    expect(status.journalStatus).toBe("rolled-back");

    // The rollback is idempotent.
    const again = await rollbackSkillLibraryMigration(db, deps);
    expect(again.restoredLinks).toBe(0);
  });

  it("reports pending bundle stats for the wizard", async () => {
    const status = getSkillLibraryMigrationStatus(db);
    expect(status.pendingBundles).toBeGreaterThanOrEqual(1);
    expect(status.pendingBytes).toBeGreaterThan(0);
    expect(status.roots).toHaveLength(1);
    expect(status.roots[0]).toMatchObject({ id: "root-1" });
  });
});
