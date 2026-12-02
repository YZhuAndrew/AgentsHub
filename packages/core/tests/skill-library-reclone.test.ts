import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DatabaseAdapter,
  SkillLibraryDB,
  closeDatabase,
  initDatabase,
} from "@agentshub/db";

import { recloneSkillIntoLibrary } from "../src/skill-library/skill-library-reclone";
import {
  installToSkillLibrary,
  type LibraryGitDeps,
} from "../src/skill-library/skill-library-install";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

const cleanups: Array<() => void> = [];

function makeRoot(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function seedRemote(
  root: string,
  repoName: string,
  files: Record<string, string>,
): string {
  const bare = path.join(root, `${repoName}.git`);
  run(root, ["init", "--bare", "-b", "main", bare]);
  const work = path.join(root, `seed-${repoName}`);
  fs.mkdirSync(work, { recursive: true });
  run(work, ["init", "-b", "main"]);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(work, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  run(work, ["add", "."]);
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]);
  run(work, ["remote", "add", "origin", bare]);
  run(work, ["push", "-q", "origin", "main"]);
  return bare;
}

function skillRow(overrides: Record<string, unknown>): void {
  db.prepare(
    `INSERT INTO skills (
       id, name, protocol_type, is_favorite, tags, created_at, updated_at,
       library_state, library_root_id, library_path, repo_kind, repo_path,
       source_url, source_directory, source_branch, content
     ) VALUES (
       @id, @name, 'skill', 0, '[]', 1, 1,
       @library_state, @library_root_id, @library_path, @repo_kind, @repo_path,
       @source_url, @source_directory, @source_branch, @content
     )`,
  ).run({
    "@library_root_id": null,
    "@library_state": null,
    "@library_path": null,
    "@repo_kind": null,
    "@repo_path": null,
    "@source_url": null,
    "@source_directory": null,
    "@source_branch": null,
    "@content": null,
    ...overrides,
  });
}

let root: string;
let libraryDir: string;
let db: DatabaseAdapter.Database;
let libraryDb: SkillLibraryDB;
let gitDeps: LibraryGitDeps;

describe("recloneSkillIntoLibrary", () => {
  beforeEach(() => {
    root = makeRoot("skill-reclone-");
    libraryDir = path.join(root, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    db = initDatabase(path.join(root, "prompthub.db"));
    libraryDb = new SkillLibraryDB(db);
    db
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_i", path: libraryDir, addedAt: "" }]),
      );
    db
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
    gitDeps = { db, libraryDb };
  });

  afterEach(() => {
    closeDatabase();
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  it("rebinds a restored missing row and folds the scan-created duplicate", async () => {
    const bare = seedRemote(root, "single-skill", {
      "SKILL.md":
        "---\nname: single-skill\ndescription: restored\n---\n\nbody\n",
    });
    // Simulate a portable-restore row: manifest fields survive, host-local
    // identity (root id, absolute path) does not.
    // 模拟可移植恢复行：清单字段保留，本机身份（根 id、绝对路径）不保留。
    skillRow({
      "@id": "restored-1",
      "@name": "single-skill",
      "@library_state": "missing",
      "@library_path": "single-skill",
      "@repo_kind": "git",
      "@repo_path": "single-skill",
      "@source_url": bare,
    });

    const result = await recloneSkillIntoLibrary(gitDeps, {
      skillId: "restored-1",
      rootId: "lib_i",
    });

    expect(result.status).toBe("rebound");
    const row = db
      .prepare(
        `SELECT library_root_id, library_path, library_state, local_repo_path
         FROM skills WHERE id = 'restored-1'`,
      )
      .get() as Record<string, unknown>;
    expect(row).toMatchObject({
      library_root_id: "lib_i",
      library_path: "single-skill",
      library_state: "active",
      local_repo_path: path.join(libraryDir, "single-skill"),
    });
    // The scan-created duplicate must have been folded away: exactly one
    // row remains on the live location and it keeps the restored identity.
    // 扫描新建的重复行必须被折并：存活位置只剩一行，且保留恢复身份。
    const rowCount = db
      .prepare(
        `SELECT COUNT(*) AS n FROM skills
         WHERE library_root_id = 'lib_i' AND library_path = 'single-skill'`,
      )
      .get() as { n: number };
    expect(rowCount.n).toBe(1);
  });

  it("reuses a same-origin directory instead of touching it", async () => {
    const bare = seedRemote(root, "reused-skill", {
      "SKILL.md": "---\nname: reused-skill\ndescription: one\n---\n\nbody\n",
    });
    const installed = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: bare,
    });
    expect(installed.status).toBe("cloned");
    // Directory vanished from the user's view (e.g. manual deletion) but a
    // same-origin clone was restored in place afterwards.
    skillRow({
      "@id": "restored-2",
      "@name": "reused-skill",
      "@library_state": "missing",
      "@library_path": "reused-skill",
      "@repo_kind": "git",
      "@repo_path": "reused-skill",
      "@source_url": bare,
    });

    const result = await recloneSkillIntoLibrary(gitDeps, {
      skillId: "restored-2",
      rootId: "lib_i",
    });

    expect(result.status).toBe("rebound");
    expect(
      fs.existsSync(path.join(libraryDir, "reused-skill", ".git")),
    ).toBe(true);
  });

  it("refuses target-conflict without touching a foreign same-name directory", async () => {
    const bare = seedRemote(root, "clash-skill", {
      "SKILL.md": "---\nname: clash-skill\ndescription: mine\n---\n\nbody\n",
    });
    const foreign = path.join(libraryDir, "clash-skill");
    fs.mkdirSync(foreign, { recursive: true });
    fs.writeFileSync(
      path.join(foreign, "SKILL.md"),
      "---\nname: clash-skill\ndescription: foreign\n---\n",
    );
    skillRow({
      "@id": "restored-3",
      "@name": "clash-skill",
      "@library_state": "missing",
      "@library_path": "clash-skill",
      "@repo_kind": "git",
      "@repo_path": "clash-skill",
      "@source_url": bare,
    });

    const result = await recloneSkillIntoLibrary(gitDeps, {
      skillId: "restored-3",
      rootId: "lib_i",
    });

    expect(result.status).toBe("target-conflict");
    // The foreign directory is untouched.
    expect(
      fs.readFileSync(path.join(foreign, "SKILL.md"), "utf8"),
    ).toContain("foreign");
    expect(fs.existsSync(path.join(foreign, ".git"))).toBe(false);
    const row = db
      .prepare(`SELECT library_state FROM skills WHERE id = 'restored-3'`)
      .get() as { library_state: string };
    expect(row.library_state).toBe("missing");
  });

  it("rebinds a deep-picked collection sub-skill to its repo-relative path", async () => {
    const bare = seedRemote(root, "collection", {
      "README.md": "collection root\n",
      "sub-skill/SKILL.md":
        "---\nname: sub-skill\ndescription: deep\n---\n\nbody\n",
    });
    skillRow({
      "@id": "restored-4",
      "@name": "sub-skill",
      "@library_state": "missing",
      "@library_path": "collection/sub-skill",
      "@repo_kind": "git",
      "@repo_path": "collection",
      "@source_url": bare,
      "@source_directory": "sub-skill",
    });

    const result = await recloneSkillIntoLibrary(gitDeps, {
      skillId: "restored-4",
      rootId: "lib_i",
    });

    expect(result.status).toBe("rebound");
    expect(result.libraryPath).toBe("collection/sub-skill");
    const row = db
      .prepare(
        `SELECT library_path, library_state, repo_path FROM skills
         WHERE id = 'restored-4'`,
      )
      .get() as Record<string, string>;
    expect(row).toMatchObject({
      library_path: "collection/sub-skill",
      library_state: "active",
      repo_path: "collection",
    });
    // The deep pick is registered so future re-scans keep finding it.
    // 深层挑选已登记，未来重扫仍能找到它。
    expect(
      libraryDb.listLibraryPicks("lib_i").some(
        (pick) => pick.skill_path === "collection/sub-skill",
      ),
    ).toBe(true);
  });

  it.each([
    ["not-clonable", { "@repo_kind": "directory", "@source_url": null }],
    ["not-found", null],
  ])("refuses %s", async (expectedCode, overrides) => {
    if (overrides) {
      skillRow({
        "@id": "plain-1",
        "@name": "plain",
        "@library_state": "missing",
        "@library_path": "plain",
        ...overrides,
      });
    }

    const result = await recloneSkillIntoLibrary(gitDeps, {
      skillId: overrides ? "plain-1" : "missing-row",
      rootId: "lib_i",
    });

    expect(result.status).toBe("refused");
    expect(result.errorCode).toBe(expectedCode);
  });
});
