import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DatabaseAdapter, SCHEMA, SkillLibraryDB } from "@agentshub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CanonicalSkillDB } from "../src/canonical-skill-db";
import { isSkillLibraryActive } from "../src/skill-library/skill-library-root";
import { configureRuntimePaths, resetRuntimePaths } from "../src/runtime-paths";
import {
  writeCanonicalStorageAuthority,
  writeRuntimeLayoutState,
} from "../src";

// The canonical bundle publication machinery retired with the skill library
// (DES-SKL-017): these tests cover the surviving library-active behavior —
// SQLite-only writes, directory-driven projection, version retirement.
// canonical bundle 发布机器已随技能库退役（DES-SKL-017）：这里覆盖存活的
// 库激活行为——纯 SQLite 写入、目录驱动投影、版本退役。
describe("canonical Skill database adapter (skill library active)", () => {
  let root: string;
  let database: DatabaseAdapter.Database;
  let skillDb: CanonicalSkillDB;
  let libraryDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "prompthub-skill-lib-active-"));
    libraryDir = path.join(root, "user-library");
    fs.mkdirSync(path.join(libraryDir, "proj"), { recursive: true });
    fs.writeFileSync(
      path.join(libraryDir, "proj", "SKILL.md"),
      "# from-dir\n",
    );
    configureRuntimePaths({ userDataPath: root });
    writeRuntimeLayoutState(root);
    writeCanonicalStorageAuthority(root, {
      consistencyId: "e".repeat(64),
      operationId: "canonical-skill-lib-test",
    });
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
    database
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([
          { id: "lib_t", path: libraryDir, addedAt: "2026-11-30" },
        ]),
      );
    database
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
    skillDb = new CanonicalSkillDB(database);
  });

  afterEach(() => {
    database.close();
    resetRuntimePaths();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("isSkillLibraryActive requires roots and completed migration", () => {
    expect(isSkillLibraryActive(database)).toBe(true);
    database
      .prepare("UPDATE settings SET value = ? WHERE key = ?")
      .run(JSON.stringify("not-started"), "skillLibraryMigrationState");
    expect(isSkillLibraryActive(database)).toBe(false);
    database
      .prepare("UPDATE settings SET value = ? WHERE key = ?")
      .run(JSON.stringify("completed"), "skillLibraryMigrationState");
    database
      .prepare("UPDATE settings SET value = ? WHERE key = ?")
      .run(JSON.stringify([]), "skillLibraryRoots");
    expect(isSkillLibraryActive(database)).toBe(false);
  });

  it("does not publish bundles or workspaces when the library is active", () => {
    const incoming = path.join(libraryDir, "incoming");
    fs.mkdirSync(incoming, { recursive: true });
    fs.writeFileSync(path.join(incoming, "SKILL.md"), "# Initial\n");

    const created = skillDb.create({
      name: "lib-created",
      protocol_type: "skill",
      content: "Initial",
      is_favorite: false,
      local_repo_path: incoming,
    });

    expect(fs.existsSync(path.join(root, "data", "skills", created.id))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(root, "cache", "skill-workspaces"))).toBe(
      false,
    );
    // The stored write target stays where the user put it instead of being
    // rewritten to a disposable workspace projection.
    // 存储的写入目标保持用户位置，不被改写成可丢弃的工作区投影。
    expect(skillDb.getById(created.id)?.local_repo_path).toBe(incoming);
  });

  it("update keeps the row derived from the directory for library-bound rows", () => {
    const libraryDb = new SkillLibraryDB(database);
    libraryDb.insertLibraryRow({
      id: "11111111-1111-4111-8111-111111111111",
      name: "proj",
      content: "stale",
      library_root_id: "lib_t",
      library_path: "proj",
      library_state: "active",
      local_repo_path: path.join(libraryDir, "proj"),
    });

    const updated = skillDb.update(
      "11111111-1111-4111-8111-111111111111",
      { description: "touched" },
    );
    expect(updated?.description).toBe("touched");

    const row = libraryDb.getLibraryRowById(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(row?.content).toBe("# from-dir\n");
    expect(row?.library_state).toBe("active");
    expect(fs.existsSync(path.join(root, "data", "skills"))).toBe(false);

    // External edits are picked up by the next write-driven projection.
    fs.writeFileSync(
      path.join(libraryDir, "proj", "SKILL.md"),
      "# edited outside\n",
    );
    skillDb.update("11111111-1111-4111-8111-111111111111", {
      version: "2.0.0",
    });
    expect(
      libraryDb.getLibraryRowById("11111111-1111-4111-8111-111111111111")
        ?.content,
    ).toBe("# edited outside\n");
  });

  it("marks a library-bound row missing when its directory disappears", () => {
    const libraryDb = new SkillLibraryDB(database);
    libraryDb.insertLibraryRow({
      id: "22222222-2222-4222-8222-222222222222",
      name: "vanishing",
      content: "x",
      library_root_id: "lib_t",
      library_path: "vanishing",
      library_state: "active",
      local_repo_path: path.join(libraryDir, "vanishing"),
    });

    skillDb.update("22222222-2222-4222-8222-222222222222", {
      description: "touch",
    });
    expect(
      libraryDb.getLibraryRowById("22222222-2222-4222-8222-222222222222")
        ?.library_state,
    ).toBe("missing");
  });

  it("version history retires: snapshots are neither created nor rolled back", () => {
    const libraryDb = new SkillLibraryDB(database);
    libraryDb.insertLibraryRow({
      id: "44444444-4444-4444-8444-444444444444",
      name: "historyless",
      content: "# x",
      library_root_id: "lib_t",
      library_path: "proj",
      library_state: "active",
      local_repo_path: path.join(libraryDir, "proj"),
    });

    expect(
      skillDb.createVersion("44444444-4444-4444-8444-444444444444", "note"),
    ).toBeNull();
    expect(
      skillDb.getVersions("44444444-4444-4444-8444-444444444444"),
    ).toHaveLength(0);
    expect(
      skillDb.rollbackVersion("44444444-4444-4444-8444-444444444444", 1)?.name,
    ).toBe("historyless");
  });

  it("delete removes only the index row, never the directory", () => {
    const libraryDb = new SkillLibraryDB(database);
    libraryDb.insertLibraryRow({
      id: "33333333-3333-4333-8333-333333333333",
      name: "deletable",
      content: "x",
      library_root_id: "lib_t",
      library_path: "deletable",
      library_state: "active",
      local_repo_path: path.join(libraryDir, "proj"),
    });

    expect(skillDb.delete("33333333-3333-4333-8333-333333333333")).toBe(true);
    expect(
      libraryDb.getLibraryRowById("33333333-3333-4333-8333-333333333333"),
    ).toBeNull();
    expect(fs.existsSync(path.join(libraryDir, "proj", "SKILL.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(root, "data", "skills"))).toBe(false);
  });
});
