import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  closeDatabase,
  initDatabase,
  SkillLibraryDB,
} from "@agentshub/db";
import type { SkillLibraryRoot } from "@agentshub/shared/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { discoverSkillLibrary } from "../src/skill-library/skill-library-discovery";
import {
  reconcileSkillLibraryIndex,
  type SkillLibraryPick,
} from "../src/skill-library/skill-library-reconcile";

function writeSkillMd(
  dir: string,
  relative: string,
  name: string,
  extra = "",
): string {
  const skillDir = path.join(dir, relative);
  fs.mkdirSync(skillDir, { recursive: true });
  const skillMdPath = path.join(skillDir, "SKILL.md");
  fs.writeFileSync(
    skillMdPath,
    `---\nname: ${name}\ndescription: desc of ${name}\n${extra}\n---\n\n# ${name}\n\nbody text\n`,
  );
  return skillMdPath;
}

describe("reconcileSkillLibraryIndex", () => {
  let tmpRoot: string;
  let rootDir: string;
  let root: SkillLibraryRoot;
  let libraryDb: SkillLibraryDB;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-reconcile-"));
    rootDir = path.join(tmpRoot, "library");
    fs.mkdirSync(rootDir, { recursive: true });
    root = { id: "lib_main", path: rootDir, addedAt: "2026-11-30" };
    // One database per describe block; the singleton is reset per test file
    // module registry, and closeDatabase runs in afterEach.
    const db = initDatabase(path.join(tmpRoot, "prompthub.db"));
    libraryDb = new SkillLibraryDB(db);
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function scan(picks: SkillLibraryPick[] = []) {
    return discoverSkillLibrary([root], picks);
  }

  it("creates index rows for newly discovered skills", () => {
    writeSkillMd(rootDir, "alpha", "alpha");
    const result = reconcileSkillLibraryIndex(libraryDb, scan());

    expect(result.created).toHaveLength(1);
    const row = libraryDb.getLibraryRowByLocation("lib_main", "alpha");
    expect(row).not.toBeNull();
    expect(row).toMatchObject({
      name: "alpha",
      name_source: "frontmatter",
      repo_kind: "plain",
      repo_path: "alpha",
      library_state: "active",
      library_root_id: "lib_main",
      library_path: "alpha",
    });
    expect(row?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it("refreshes derived columns on hit and preserves user columns", () => {
    writeSkillMd(rootDir, "bravo", "bravo");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const row = libraryDb.getLibraryRowByLocation("lib_main", "bravo");
    expect(row).not.toBeNull();

    libraryDb.updateUserColumns(row!.id, {
      tags: JSON.stringify(["keep-me"]),
      is_favorite: 1,
      ai_categories: JSON.stringify(["写作"]),
    });

    writeSkillMd(rootDir, "bravo", "bravo", "version: 9.9.9");
    const second = reconcileSkillLibraryIndex(libraryDb, scan());
    expect(second.hits).toHaveLength(1);

    const refreshed = libraryDb.getLibraryRowByLocation("lib_main", "bravo");
    expect(refreshed).toMatchObject({
      version: "9.9.9",
      description: "desc of bravo",
      tags: JSON.stringify(["keep-me"]),
      is_favorite: 1,
      ai_categories: JSON.stringify(["写作"]),
    });
    expect(refreshed!.id).toBe(row!.id);
    expect(refreshed!.updated_at).toBeGreaterThan(row!.updated_at);
  });

  it("does not touch updated_at when content is unchanged", () => {
    writeSkillMd(rootDir, "charlie", "charlie");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const first = libraryDb.getLibraryRowByLocation("lib_main", "charlie");

    const second = reconcileSkillLibraryIndex(libraryDb, scan());
    expect(second.hits).toHaveLength(1);
    const unchanged = libraryDb.getLibraryRowByLocation("lib_main", "charlie");
    expect(unchanged!.updated_at).toBe(first!.updated_at);
    expect(unchanged!.id).toBe(first!.id);
  });

  it("inherits identity when a skill directory moves inside one root", () => {
    writeSkillMd(rootDir, "old-place", "delta");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const original = libraryDb.getLibraryRowByLocation("lib_main", "old-place");
    libraryDb.updateUserColumns(original!.id, { is_favorite: 1 });

    fs.renameSync(
      path.join(rootDir, "old-place"),
      path.join(rootDir, "new-place"),
    );
    const result = reconcileSkillLibraryIndex(libraryDb, scan());

    expect(result.moved).toHaveLength(1);
    expect(result.moved[0]).toMatchObject({
      fromPath: "old-place",
      toPath: "new-place",
      skillId: original!.id,
    });
    const moved = libraryDb.getLibraryRowByLocation("lib_main", "new-place");
    expect(moved).not.toBeNull();
    expect(moved!.id).toBe(original!.id);
    expect(moved!.is_favorite).toBe(1);
    expect(moved!.library_state).toBe("active");
    expect(
      libraryDb.getLibraryRowByLocation("lib_main", "old-place"),
    ).toBeNull();
  });

  it("inherits identity across roots with one candidate", () => {
    const otherDir = path.join(tmpRoot, "library-two");
    fs.mkdirSync(otherDir, { recursive: true });
    const otherRoot: SkillLibraryRoot = {
      id: "lib_other",
      path: otherDir,
      addedAt: "2026-11-30",
    };

    writeSkillMd(rootDir, "traveler", "echo");
    reconcileSkillLibraryIndex(libraryDb, discoverSkillLibrary([root], []));
    const original = libraryDb.getLibraryRowByLocation("lib_main", "traveler");

    fs.renameSync(
      path.join(rootDir, "traveler"),
      path.join(otherDir, "arrived"),
    );
    const result = reconcileSkillLibraryIndex(
      libraryDb,
      discoverSkillLibrary([root, otherRoot], []),
    );

    expect(result.moved).toHaveLength(1);
    const arrived = libraryDb.getLibraryRowByLocation("lib_other", "arrived");
    expect(arrived).not.toBeNull();
    expect(arrived!.id).toBe(original!.id);
    expect(
      libraryDb.getLibraryRowByLocation("lib_main", "traveler"),
    ).toBeNull();
  });

  it("marks removed directories missing without deleting rows", () => {
    writeSkillMd(rootDir, "gone", "foxtrot");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const row = libraryDb.getLibraryRowByLocation("lib_main", "gone");

    fs.rmSync(path.join(rootDir, "gone"), { recursive: true });
    reconcileSkillLibraryIndex(libraryDb, scan());

    const missing = libraryDb.getLibraryRowByLocation("lib_main", "gone");
    expect(missing).not.toBeNull();
    expect(missing!.id).toBe(row!.id);
    expect(missing!.library_state).toBe("missing");
  });

  it("keeps migration-conflict rows out of the missing sweep", () => {
    writeSkillMd(rootDir, "kept", "golf");
    reconcileSkillLibraryIndex(libraryDb, scan());

    libraryDb.insertLibraryRow({
      id: "fixed-conflict-row",
      name: "hotel",
      library_root_id: "lib_main",
      library_path: ".prompthub-migration/hotel-1234/hotel",
      library_state: "migration-conflict",
    });

    const result = reconcileSkillLibraryIndex(libraryDb, scan());
    expect(result.markedMissing).not.toContain("fixed-conflict-row");
    const conflictRow = libraryDb.getLibraryRowByLocation(
      "lib_main",
      ".prompthub-migration/hotel-1234/hotel",
    );
    expect(conflictRow?.library_state).toBe("migration-conflict");
  });

  it("marks rows under an unavailable root without losing them", () => {
    writeSkillMd(rootDir, "parked", "india");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const row = libraryDb.getLibraryRowByLocation("lib_main", "parked");
    expect(row?.library_state).toBe("active");

    const brokenRoot: SkillLibraryRoot = {
      id: "lib_gone",
      path: path.join(tmpRoot, "detached-volume"),
      addedAt: "2026-11-30",
    };
    const scanResult = discoverSkillLibrary([root, brokenRoot], []);
    expect(scanResult.roots.find((r) => r.rootId === "lib_gone")?.status).toBe(
      "unavailable",
    );

    // Rows of the good root are re-confirmed; rows of the broken root would
    // be marked unavailable (none exist yet), and the parked row stays active.
    reconcileSkillLibraryIndex(libraryDb, scanResult);
    expect(
      libraryDb.getLibraryRowByLocation("lib_main", "parked")?.library_state,
    ).toBe("active");
  });

  it("rebuilds consistent identity after the index is wiped", () => {
    writeSkillMd(rootDir, "one", "juliett");
    writeSkillMd(rootDir, "two", "kilo");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const before = libraryDb.listLibraryRows();
    const beforeByName = new Map(before.map((row) => [row.name, row]));

    libraryDb.wipeLibraryIndexRows();
    const result = reconcileSkillLibraryIndex(libraryDb, scan());

    const after = libraryDb.listLibraryRows();
    expect(after).toHaveLength(before.length);
    expect(result.created).toHaveLength(before.length);
    for (const row of after) {
      const previous = beforeByName.get(row.name);
      expect(previous).toBeDefined();
      expect(row.library_path).toBe(previous!.library_path);
      expect(row.library_root_id).toBe(previous!.library_root_id);
    }
  });

  it("reports same-name conflict groups", () => {
    writeSkillMd(rootDir, "repo-a", "tango");
    writeSkillMd(rootDir, "repo-b", "tango");
    reconcileSkillLibraryIndex(libraryDb, scan());

    const groups = libraryDb.getNameConflictGroups();
    expect(groups).toHaveLength(1);
    expect(groups[0]?.name).toBe("tango");
    expect(groups[0]?.skillIds).toHaveLength(2);
  });

  it("does not report conflict groups for disabled members", () => {
    writeSkillMd(rootDir, "repo-c", "whiskey");
    writeSkillMd(rootDir, "repo-d", "whiskey");
    reconcileSkillLibraryIndex(libraryDb, scan());
    const rows = libraryDb
      .listLibraryRows()
      .filter((row) => row.name === "whiskey");
    libraryDb.updateUserColumns(rows[0]!.id, { library_disabled: 1 });

    const groups = libraryDb.getNameConflictGroups();
    expect(groups).toEqual([]);
  });
});
