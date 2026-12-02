import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closeDatabase,
  initDatabase,
  SkillLibraryDB,
} from "@agentshub/db";
import { configureRuntimePaths } from "../src/runtime-paths";

import { CanonicalSkillDB } from "../src/canonical-skill-db";
import { installToSkillLibrary } from "../src/skill-library/skill-library-install";
import { fastForwardUpdate } from "../src/skill-library/skill-git-operations";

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
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "s"]);
  run(work, ["remote", "add", "origin", bare]);
  run(work, ["push", "-q", "origin", "main"]);
  return bare;
}

/**
 * TEST-SKL-016 regression guard: with the skill library active, the whole
 * write surface (create via install, edit, update via ff, delete) must
 * leave the canonical bundle (`data/skills/`) and the managed workspace
 * cache (`cache/skill-workspaces/`) untouched — the library directory is
 * the only content authority.
 * TEST-SKL-016 回归守卫：技能库激活后，全部写操作（安装即新建、编辑、
 * ff 更新、删除）都不得触碰 canonical bundle（data/skills/）与托管工作
 * 区缓存（cache/skill-workspaces/）——技能库目录是唯一内容权威。
 */
describe("skill library no-bundle writes (TEST-SKL-016)", () => {
  let tmpRoot: string;
  let libraryDir: string;
  let db: ReturnType<typeof initDatabase>;
  let skillDb: CanonicalSkillDB;
  let libraryDb: SkillLibraryDB;

  function bundleSnapshot(dir: string): string {
    if (!fs.existsSync(dir)) return "absent";
    const files = fs.readdirSync(dir).sort();
    return `${files.length}:${files.join(",")}`;
  }

  function bundleState(): { skills: string; workspaces: string } {
    return {
      skills: bundleSnapshot(path.join(tmpRoot, "data", "skills")),
      workspaces: bundleSnapshot(path.join(tmpRoot, "cache", "skill-workspaces")),
    };
  }

  beforeEach(() => {
    tmpRoot = makeRoot("skill-no-bundle-");
    configureRuntimePaths({ userDataPath: tmpRoot });
    fs.mkdirSync(path.join(tmpRoot, "data"), { recursive: true });
    db = initDatabase(path.join(tmpRoot, "data", "prompthub.db"));
    skillDb = new CanonicalSkillDB(db);
    libraryDb = new SkillLibraryDB(db);
    libraryDir = path.join(tmpRoot, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    db
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_i", path: libraryDir, addedAt: "" }]),
      );
    db
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
  });

  afterEach(() => {
    closeDatabase();
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  it("create/edit/install/update/delete never touch the bundle or workspace cache", async () => {
    const remote = seedRemote(tmpRoot, "installed-skill", {
      "SKILL.md":
        "---\nname: installed-skill\ndescription: one\n---\n\nbody\n",
    });

    const before = bundleState();

    // ── 新建（安装即克隆进库）──
    const created = await installToSkillLibrary(
      { db, libraryDb },
      {
        rootId: "lib_i",
        newSkill: { name: "fresh-skill", content: "# Fresh\n" },
      },
    );
    expect(["created", "created-plain"]).toContain(created.status);

    // ── 安装（git 来源）──
    const installed = await installToSkillLibrary(
      { db, libraryDb },
      { rootId: "lib_i", sourceUrl: remote },
    );
    expect(installed.status).toBe("cloned");

    // ── 编辑（写文件 + 更新行）──
    const skillMdPath = path.join(libraryDir, "fresh-skill", "SKILL.md");
    fs.writeFileSync(
      skillMdPath,
      "---\nname: fresh-skill\ndescription: edited\n---\n\nedited body\n",
    );
    const freshRow = libraryDb.getLibraryRowByLocation(
      "lib_i",
      "fresh-skill",
    );
    expect(freshRow).not.toBeNull();
    const updated = skillDb.update(freshRow!.id, {
      instructions:
        "---\nname: fresh-skill\ndescription: edited\n---\n\nedited body\n",
    });
    expect(updated).not.toBeNull();
    // The projection mirrors SKILL.md content (TEST-SKL-003 contract).
    // 投影镜像 SKILL.md 正文（TEST-SKL-003 契约）。
    expect(skillDb.getById(freshRow!.id)?.content).toContain("edited body");

    // ── 更新（远端前进一格后 fast-forward）──
    const work = path.join(tmpRoot, "push-work");
    run(tmpRoot, ["clone", "-q", remote, work]);
    fs.writeFileSync(path.join(work, "SKILL.md"), "# updated\n");
    run(work, ["add", "."]);
    run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "u"]);
    run(work, ["push", "-q", "origin", "main"]);
    const ff = await fastForwardUpdate({
      repoDir: path.join(libraryDir, "installed-skill"),
    });
    expect(["updated", "up-to-date"]).toContain(ff.status);

    // ── 删除（只删索引行，绝不动目录）──
    expect(skillDb.delete(freshRow!.id)).toBe(true);

    const after = bundleState();
    expect(after).toEqual(before);
    // And the library itself did receive the content.
    // 而技能库本身确实收到了内容。
    expect(fs.existsSync(path.join(libraryDir, "fresh-skill", "SKILL.md"))).toBe(
      true,
    );
    expect(
      fs.readFileSync(path.join(libraryDir, "installed-skill", "SKILL.md"), "utf8"),
    ).toContain("updated");
  });
});
