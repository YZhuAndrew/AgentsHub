import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DatabaseAdapter, SCHEMA, SkillLibraryDB } from "@agentshub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CanonicalSkillDB } from "../src/canonical-skill-db";
import { isSkillLibraryActive } from "../src/skill-library/skill-library-root";
import {
  getCanonicalSkillWorkspacePath,
  publishCanonicalSkill,
} from "../src/canonical-skill-library";
import { readSkillResourceBundle } from "../src/skill-resource-schema";
import { configureRuntimePaths, resetRuntimePaths } from "../src/runtime-paths";
import {
  writeCanonicalStorageAuthority,
  writeRuntimeLayoutState,
} from "../src";

describe("canonical Skill database adapter", () => {
  let root: string;
  let database: DatabaseAdapter.Database;
  let skillDb: CanonicalSkillDB;
  let sourcePath: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "prompthub-canonical-skill-"));
    configureRuntimePaths({ userDataPath: root });
    writeRuntimeLayoutState(root);
    writeCanonicalStorageAuthority(root, {
      consistencyId: "d".repeat(64),
      operationId: "canonical-skill-test",
    });
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
    skillDb = new CanonicalSkillDB(database);
    sourcePath = path.join(root, "incoming-skill");
    fs.mkdirSync(sourcePath);
    fs.writeFileSync(path.join(sourcePath, "SKILL.md"), "# Initial\n");
  });

  afterEach(() => {
    database.close();
    resetRuntimePaths();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("publishes DB mutations and keeps the writable workspace disposable", () => {
    const created = skillDb.create({
      name: "canonical-skill",
      protocol_type: "skill",
      content: "Initial",
      is_favorite: false,
      local_repo_path: sourcePath,
    });
    const bundlePath = path.join(root, "data", "skills", created.id);
    const workspacePath = getCanonicalSkillWorkspacePath(created.id);

    expect(skillDb.getById(created.id)?.local_repo_path).toBe(workspacePath);
    expect(fs.readFileSync(path.join(workspacePath, "SKILL.md"), "utf8")).toBe(
      "# Initial\n",
    );
    expect(readSkillResourceBundle(bundlePath).bundleManifest.revision).toBe(1);

    fs.writeFileSync(path.join(workspacePath, "SKILL.md"), "# Updated\n");
    skillDb.update(created.id, {
      content: "Updated",
      directory_fingerprint: "f".repeat(64),
    });
    expect(
      fs.readFileSync(path.join(bundlePath, "files", "SKILL.md"), "utf8"),
    ).toBe("# Updated\n");
    expect(readSkillResourceBundle(bundlePath).bundleManifest.revision).toBe(2);

    skillDb.createVersion(created.id, "snapshot", [
      { relativePath: "SKILL.md", content: "# Updated\n" },
    ]);
    expect(readSkillResourceBundle(bundlePath).versions).toHaveLength(1);
    expect(skillDb.delete(created.id)).toBe(true);
    expect(fs.existsSync(bundlePath)).toBe(false);
    expect(fs.existsSync(workspacePath)).toBe(false);
  });

  it("skips republication when a mutation does not change persisted content", () => {
    const created = skillDb.create({
      name: "noop-skill",
      protocol_type: "skill",
      content: "Initial",
      is_favorite: false,
      local_repo_path: sourcePath,
    });
    const bundlePath = path.join(root, "data", "skills", created.id);
    const baseline = readSkillResourceBundle(bundlePath).bundleManifest;
    expect(baseline.revision).toBe(1);

    // DB 层每次 update 都会刷新 updated_at；只有行级簿记变化时不得
    // 重发布，否则任何 no-op 写入都会推高 revision 并重写工作区。
    skillDb.update(created.id, {});
    const afterNoop = readSkillResourceBundle(bundlePath).bundleManifest;
    expect(afterNoop.revision).toBe(baseline.revision);
    expect(afterNoop.contentHash).toBe(baseline.contentHash);

    skillDb.update(created.id, { description: "changed" });
    expect(readSkillResourceBundle(bundlePath).bundleManifest.revision).toBe(
      baseline.revision + 1,
    );

    skillDb.update(created.id, { description: "changed" });
    expect(readSkillResourceBundle(bundlePath).bundleManifest.revision).toBe(
      baseline.revision + 1,
    );

    const workspacePath = getCanonicalSkillWorkspacePath(created.id);
    fs.writeFileSync(path.join(workspacePath, "SKILL.md"), "# Changed\n");
    skillDb.update(created.id, { directory_fingerprint: "a".repeat(64) });
    const afterPackageChange = readSkillResourceBundle(bundlePath);
    expect(afterPackageChange.bundleManifest.revision).toBe(
      baseline.revision + 2,
    );
    expect(
      fs.readFileSync(path.join(bundlePath, "files", "SKILL.md"), "utf8"),
    ).toBe("# Changed\n");
  });

  it("rolls back a failed bundle replacement without touching the prior bundle", () => {
    const created = skillDb.create({
      name: "canonical-skill",
      protocol_type: "skill",
      content: "Initial",
      is_favorite: false,
      local_repo_path: sourcePath,
    });
    const before = readSkillResourceBundle(
      path.join(root, "data", "skills", created.id),
    );

    expect(() =>
      publishCanonicalSkill({
        skill: { ...created, content: "Broken", updated_at: Date.now() },
        versions: [],
        packageSourcePath: sourcePath,
        injectPublicationFailure() {
          throw new Error("disk full");
        },
      }),
    ).toThrow("disk full");

    const restored = readSkillResourceBundle(
      path.join(root, "data", "skills", created.id),
    );
    expect(restored.skill.content).toBe(before.skill.content);
    expect(restored.bundleManifest.revision).toBe(
      before.bundleManifest.revision,
    );
  });

  it("restores the pending row and bundle when package finalization cannot publish", () => {
    const pending = skillDb.create({
      name: "unsafe-finalization",
      protocol_type: "skill",
      content: "Pending",
      is_favorite: false,
      source_last_error: "PACKAGE_OPERATION_PENDING",
    });
    const bundlePath = path.join(root, "data", "skills", pending.id);
    const before = readSkillResourceBundle(bundlePath);
    const unsafeSource = path.join(root, "unsafe-source");
    fs.mkdirSync(unsafeSource);
    fs.writeFileSync(path.join(unsafeSource, "SKILL.md"), "# Unsafe\n");
    fs.symlinkSync(sourcePath, path.join(unsafeSource, "linked"));

    expect(() =>
      skillDb.finalizePackageInstall(
        pending.id,
        {
          content: "Installed",
          local_repo_path: unsafeSource,
          source_last_error: null,
        },
        "Initial store install",
        [{ relativePath: "SKILL.md", content: "# Unsafe\n" }],
      ),
    ).toThrow(/symbolic link/u);

    expect(skillDb.getById(pending.id)).toMatchObject({
      content: "Pending",
      currentVersion: 0,
      source_last_error: "PACKAGE_OPERATION_PENDING",
    });
    expect(skillDb.getVersions(pending.id)).toHaveLength(0);
    const restored = readSkillResourceBundle(bundlePath);
    expect(restored.bundleManifest.revision).toBe(
      before.bundleManifest.revision,
    );
    expect(restored.skill.content).toBe("Pending");
  });

  it("hydrates canonical Skill workspaces only once per database connection", () => {
    const created = skillDb.create({
      name: "one-shot-hydration",
      protocol_type: "skill",
      content: "Initial",
      is_favorite: false,
      local_repo_path: sourcePath,
    });
    const workspacePath = getCanonicalSkillWorkspacePath(created.id);

    skillDb.reconcileCanonicalWorkspaces();
    fs.rmSync(workspacePath, { recursive: true, force: true });
    new CanonicalSkillDB(database).reconcileCanonicalWorkspaces();

    expect(fs.existsSync(workspacePath)).toBe(false);
  });

  // 2026-09-06 事故回归:201/272 个 bundle 的 files/ 被「源目录缺失→静默空
  // 清单→整目录替换发布」抹掉。以下用例锁死:只要当前 bundle 还持有包载荷,
  // 任何发布都不得把它擦掉。
  describe("package wipe defense", () => {
    function createPackagedSkill(name: string): string {
      const created = skillDb.create({
        name,
        protocol_type: "skill",
        content: "Initial",
        is_favorite: false,
        local_repo_path: sourcePath,
      });
      expect(
        fs.readFileSync(
          path.join(root, "data", "skills", created.id, "files", "SKILL.md"),
          "utf8",
        ),
      ).toBe("# Initial\n");
      return created.id;
    }

    function breakLocalRepoPath(skillId: string, brokenPath: string): void {
      database
        .prepare("UPDATE skills SET local_repo_path = ? WHERE id = ?")
        .run(brokenPath, skillId);
    }

    it("keeps the bundle package when the source directory has vanished", () => {
      const skillId = createPackagedSkill("vanished-source");
      const bundlePath = path.join(root, "data", "skills", skillId);
      const missingPath = path.join(root, "gone", "workspace");
      breakLocalRepoPath(skillId, missingPath);

      skillDb.update(skillId, { description: "changed after catalog rebuild" });

      expect(
        fs.readFileSync(path.join(bundlePath, "files", "SKILL.md"), "utf8"),
      ).toBe("# Initial\n");
      const bundle = readSkillResourceBundle(bundlePath);
      expect(bundle.packageFiles.map((file) => file.path)).toContain(
        "SKILL.md",
      );
    });

    it("keeps the bundle package when the source directory exists but is empty", () => {
      const skillId = createPackagedSkill("emptied-source");
      const bundlePath = path.join(root, "data", "skills", skillId);
      const emptiedPath = path.join(root, "emptied-workspace");
      fs.mkdirSync(emptiedPath);
      breakLocalRepoPath(skillId, emptiedPath);

      skillDb.update(skillId, { description: "changed" });

      expect(
        fs.readFileSync(path.join(bundlePath, "files", "SKILL.md"), "utf8"),
      ).toBe("# Initial\n");
    });

    it("self-heals the stale workspace path after publishing through it", () => {
      const skillId = createPackagedSkill("stale-path-heal");
      const workspacePath = getCanonicalSkillWorkspacePath(skillId);
      fs.rmSync(workspacePath, { recursive: true, force: true });
      const missingPath = path.join(root, "gone", "workspace");
      breakLocalRepoPath(skillId, missingPath);

      skillDb.update(skillId, { description: "changed" });

      expect(skillDb.getById(skillId)?.local_repo_path).toBe(workspacePath);
      expect(
        fs.readFileSync(path.join(workspacePath, "SKILL.md"), "utf8"),
      ).toBe("# Initial\n");
    });

    it("still publishes package-less skills without files payloads", () => {
      const created = skillDb.create({
        name: "db-only-skill",
        protocol_type: "skill",
        content: "Initial",
        is_favorite: false,
      });
      const bundlePath = path.join(root, "data", "skills", created.id);
      expect(readSkillResourceBundle(bundlePath).packageFiles).toHaveLength(0);

      skillDb.update(created.id, { description: "changed" });

      expect(readSkillResourceBundle(bundlePath).packageFiles).toHaveLength(0);
      expect(fs.existsSync(path.join(bundlePath, "files"))).toBe(false);
    });
  });
});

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
    expect(fs.existsSync(getCanonicalSkillWorkspacePath(created.id))).toBe(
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

  it("workspace reconciliation is a no-op when the library is active", () => {
    skillDb.reconcileCanonicalWorkspaces();
    expect(fs.existsSync(path.join(root, "cache", "skill-workspaces"))).toBe(
      false,
    );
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
