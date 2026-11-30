import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

import {
  installToSkillLibrary,
  type LibraryGitDeps,
} from "../src/skill-library/skill-library-install";
import { SkillLibraryDB } from "@agentshub/db";
import { DatabaseAdapter, closeDatabase, initDatabase } from "@agentshub/db";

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
  branch = "main",
): string {
  const bare = path.join(root, `${repoName}.git`);
  run(root, ["init", "--bare", "-b", branch, bare]);
  const work = path.join(root, `seed-${repoName}`);
  fs.mkdirSync(work, { recursive: true });
  run(work, ["init", "-b", branch]);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(work, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  run(work, ["add", "."]);
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]);
  run(work, ["remote", "add", "origin", bare]);
  run(work, ["push", "-q", "origin", branch]);
  return bare;
}

describe("installToSkillLibrary", () => {
  let root: string;
  let libraryDir: string;
  let db: ReturnType<typeof initDatabase>;
  let libraryDb: SkillLibraryDB;
  let gitDeps: LibraryGitDeps;

  beforeEach(() => {
    root = makeRoot("skill-install-");
    libraryDir = path.join(root, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    db = initDatabase(path.join(root, "prompthub.db"));
    libraryDb = new SkillLibraryDB(db);
    libraryDb.updateUserColumns("__none__", {});
    // Configure one library root + completed migration so installs land.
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

  it("clones a single-skill repo into the library preserving .git", async () => {
    const bare = seedRemote(root, "single-skill", {
      "SKILL.md": "---\nname: single-skill\ndescription: one\n---\n\nbody\n",
    });

    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: bare,
    });

    const target = path.join(libraryDir, "single-skill");
    expect(fs.existsSync(path.join(target, ".git"))).toBe(true);
    expect(result.libraryPaths).toEqual(["single-skill"]);
    const row = libraryDb.getLibraryRowByLocation("lib_i", "single-skill");
    expect(row).toMatchObject({ name: "single-skill", repo_kind: "git" });
  });

  it("cleans up the temp clone when the clone fails", async () => {
    const missing = path.join(root, "does-not-exist.git");
    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: missing,
    });
    expect(result.status).toBe("clone-failed");
    // No half-installed target or temp clone remains.
    expect(fs.existsSync(libraryDir)).toBe(true);
    const stray = fs
      .readdirSync(libraryDir)
      .filter((name) => name.includes(".clone-"));
    expect(stray).toEqual([]);
  });

  it("reuses an existing clone of the same repository", async () => {
    const bare = seedRemote(root, "reuse-repo", {
      "SKILL.md": "---\nname: reuse\ndescription: r\n---\n\nv1\n",
    });
    const first = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: bare,
    });
    expect(first.status).toBe("cloned");

    const second = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: bare,
    });
    expect(second.status).toBe("reused");
    expect(second.libraryPaths).toEqual(first.libraryPaths);
    // Still one directory on disk.
    expect(fs.readdirSync(libraryDir).sort()).toEqual(["reuse-repo"]);
  });

  it("rejects a same-name directory with a different origin", async () => {
    seedRemote(root, "name-clash", {
      "SKILL.md": "---\nname: clash\ndescription: a\n---\n",
    });
    fs.mkdirSync(path.join(libraryDir, "name-clash"), { recursive: true });
    fs.writeFileSync(
      path.join(libraryDir, "name-clash", "SKILL.md"),
      "---\nname: clash\ndescription: unrelated plain dir\n---\n",
    );

    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: path.join(root, "name-clash.git"),
    });
    expect(result.status).toBe("target-conflict");
    // The existing directory must be byte-identical to before.
    expect(
      fs.readFileSync(path.join(libraryDir, "name-clash", "SKILL.md"), "utf8"),
    ).toContain("unrelated plain dir");
  });

  it("indexes collection repos depth-2 and registers picked deep skills", async () => {
    const bare = seedRemote(root, "collection", {
      "docs/readme.md": "not a skill\n",
      "top/SKILL.md": "---\nname: top-skill\ndescription: t\n---\n",
      "collection/sub-a/SKILL.md": "---\nname: sub-a\ndescription: a\n---\n",
      "collection/deep/nested/SKILL.md":
        "---\nname: deep-skill\ndescription: d\n---\n",
    });

    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: bare,
      deepPick: "collection/deep/nested",
    });

    expect(result.status).toBe("cloned");
    // collection/top is depth-2 (auto), collection/sub-a is depth-3 inside
    // the same-name subdir (only via pick), deep/nested via the pick.
    // collection/top 是深度 2（自动）；collection/sub-a 在同名子目录内属
    // 深度 3（仅经挑选）；deep/nested 经挑选。
    expect(result.libraryPaths).toEqual([
      "collection/collection/deep/nested",
      "collection/top",
    ]);
    // The deep path is registered so future rescans keep finding it.
    const picks = db
      .prepare("SELECT repo_path, skill_path FROM skill_library_picks")
      .all() as Array<{ repo_path: string; skill_path: string }>;
    expect(picks).toContainEqual({
      repo_path: "collection",
      skill_path: "collection/collection/deep/nested",
    });
  });

  it("falls back to a plain directory when git is unavailable", async () => {
    // A non-git payload: a plain directory without any .git inside.
    // 非 git 载荷：不含任何 .git 的纯目录。
    const plainSource = path.join(root, "plain-payload");
    fs.mkdirSync(plainSource, { recursive: true });
    fs.writeFileSync(
      path.join(plainSource, "SKILL.md"),
      "---\nname: no-git\ndescription: n\n---\n",
    );
    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      sourceUrl: "https://example.com/no-git-repo.git",
      gitAvailable: false,
      copySource: { fromDir: plainSource },
    });
    expect(result.status).toBe("plain");
    const target = path.join(libraryDir, "no-git-repo");
    expect(fs.existsSync(path.join(target, ".git"))).toBe(false);
    expect(fs.existsSync(path.join(target, "SKILL.md"))).toBe(true);
    expect(result.libraryPaths).toEqual(["no-git-repo"]);
  });

  it("initializes a new skill with git when creating from scratch", async () => {
    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      newSkill: { name: "brand-new", content: "---\nname: brand-new\n---\n\nhi\n" },
    });
    expect(result.status).toBe("created");
    const target = path.join(libraryDir, "brand-new");
    expect(fs.existsSync(path.join(target, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".git"))).toBe(true);
    expect(result.libraryPaths).toEqual(["brand-new"]);
  });

  it("falls back to a plain directory when creating without git", async () => {
    const result = await installToSkillLibrary(gitDeps, {
      rootId: "lib_i",
      gitAvailable: false,
      newSkill: { name: "plain-new", content: "---\nname: plain-new\n---\n" },
    });
    expect(result.status).toBe("created-plain");
    const target = path.join(libraryDir, "plain-new");
    expect(fs.existsSync(path.join(target, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".git"))).toBe(false);
  });
});
