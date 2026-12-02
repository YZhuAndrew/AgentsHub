/**
 * @vitest-environment node
 *
 * TEST-SKL-017 regression: a library-bound git skill supports the full
 * operational parity set — check updates, fast-forward update, publish
 * (push back), link remote (plain directory), and distribution symlinks —
 * against real git repos and real platform directories.
 * TEST-SKL-017 回归：库绑定的 git 技能支持完整操作对等集——检查更新、
 * ff 更新、回传、关联远端（普通目录）与分发软链——全部走真实 git 仓库
 * 与真实平台目录。
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  dialog: { showOpenDialog: vi.fn() },
}));

import { closeDatabase, initDatabase, SkillLibraryDB } from "@agentshub/db";
import { configureRuntimePaths, linkRepoToTargetAtomic } from "@agentshub/core";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";

import {
  readSkillGitState,
  runSkillGitFetch,
  runSkillGitFastForward,
} from "../../../src/main/services/skill-git-service";
import { setSkillLibraryDbAccessor } from "../../../src/main/services/skill-library-resolve";
import { linkSkillLibraryRemote } from "../../../src/main/services/skill-git-link-service";
import {
  previewSkillRepoPublish,
  publishSkillToGitRepo,
} from "../../../src/main/services/skill-repo-publish";

let tmpRoot: string;
let libraryDir: string;
let bare: string;
let db: ReturnType<typeof initDatabase>;

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function gitOut(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function seedRemote(): string {
  bare = path.join(tmpRoot, "origin.git");
  run(tmpRoot, ["init", "--bare", "-b", "main", bare]);
  const work = path.join(tmpRoot, "seed");
  fs.mkdirSync(work, { recursive: true });
  run(work, ["init", "-b", "main"]);
  fs.writeFileSync(path.join(work, "SKILL.md"), "remote v1\n");
  run(work, ["add", "."]);
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "s"]);
  run(work, ["remote", "add", "origin", bare]);
  run(work, ["push", "-q", "origin", "main"]);
  return bare;
}

function cloneIntoLibrary(): { unit: string; skillId: string } {
  const unit = path.join(libraryDir, "writer-repo");
  execFileSync("git", ["clone", "--", bare, unit]);
  const row = new SkillLibraryDB(db);
  return { unit, skillId: "" };
}

function insertGitSkillRow(skillId: string, unit: string): void {
  db.run(
    `INSERT INTO skills (
       id, name, protocol_type, is_favorite, tags, created_at, updated_at,
       library_state, library_root_id, library_path, repo_kind, repo_path,
       source_url, local_repo_path
     ) VALUES (?, 'writer', 'skill', 0, '[]', 1, 1,
       'active', 'lib_i', 'writer-repo', 'git', 'writer-repo', ?, ?)`,
    [skillId, bare, unit],
  );
}

function insertPlainSkillRow(skillId: string, dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "SKILL.md"),
    "---\nname: plain-skill\ndescription: p\n---\n\nbody\n",
  );
  db.run(
    `INSERT INTO skills (
       id, name, protocol_type, is_favorite, tags, created_at, updated_at,
       library_state, library_root_id, library_path, repo_kind, repo_path,
       local_repo_path
     ) VALUES (?, 'plain-skill', 'skill', 0, '[]', 1, 1,
       'active', 'lib_i', 'plain-repo', 'plain', 'plain-repo', ?)`,
    [skillId, dir],
  );
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-library-parity-"));
  configureRuntimePaths({ userDataPath: tmpRoot });
  fs.mkdirSync(path.join(tmpRoot, "data"), { recursive: true });
  db = initDatabase(path.join(tmpRoot, "data", "prompthub.db"));
  libraryDir = path.join(tmpRoot, "library");
  fs.mkdirSync(libraryDir, { recursive: true });
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryRoots', ?)",
    JSON.stringify([
      { id: "lib_i", path: libraryDir, addedAt: new Date().toISOString() },
    ]),
  );
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryMigrationState', ?)",
    JSON.stringify("completed"),
  );
  setSkillLibraryDbAccessor(() => db);
  seedRemote();
});

afterEach(() => {
  setSkillLibraryDbAccessor(null);
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("skill library parity (TEST-SKL-017)", () => {
  it("checks updates, fast-forwards, publishes back, and distributes", async () => {
    const unit = path.join(libraryDir, "writer-repo");
    execFileSync("git", ["clone", "--", bare, unit]);
    const skillId = "skill-git-1";
    insertGitSkillRow(skillId, unit);

    // ── 检查更新: remote advances, fetch reports behind ──
    const remoteWork = path.join(tmpRoot, "advance");
    run(tmpRoot, ["clone", "-q", bare, remoteWork]);
    fs.writeFileSync(path.join(remoteWork, "NOTE.md"), "v2\n");
    run(remoteWork, ["add", "."]);
    run(remoteWork, [
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-m",
      "v2",
    ]);
    run(remoteWork, ["push", "-q", "origin", "main"]);

    const fetched = await runSkillGitFetch(db, skillId);
    expect(fetched).not.toBeNull();
    expect(fetched?.fetch?.status).toBe("update-available");
    expect(fetched?.state?.behind).toBe(1);
    expect(fetched?.remoteHeadCommit).toBeTruthy();
    // The persisted status survives reads (badge data path).
    // 持久化状态在读取后可复用（徽标数据路径）。
    const state = await readSkillGitState(db, skillId);
    expect(state?.state?.behind).toBe(1);

    // ── 更新: fast-forward applies the remote commit ──
    const ff = await runSkillGitFastForward(db, skillId);
    expect(ff?.status).toBe("updated");
    expect(
      fs.readFileSync(path.join(unit, "NOTE.md"), "utf8"),
    ).toContain("v2");

    // ── 分发: platform dir gets an atomic symlink at the repo unit ──
    const platformDir = path.join(tmpRoot, "platform", "skills");
    fs.mkdirSync(platformDir, { recursive: true });
    await linkRepoToTargetAtomic(unit, path.join(platformDir, "writer-repo"));
    const linkPath = path.join(platformDir, "writer-repo");
    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(
      fs.readFileSync(path.join(linkPath, "NOTE.md"), "utf8"),
    ).toContain("v2");

    // ── 回传: local edit publishes to origin ──
    fs.writeFileSync(path.join(unit, "SKILL.md"), "local v3\n");
    const target = {
      localDir: unit,
      repoDir: unit,
      subDirectory: "",
      remoteUrl: bare,
      branch: "main",
    };
    const skill = { id: skillId, name: "writer" };
    const preview = await previewSkillRepoPublish({ skill, target });
    expect(preview.upToDate).toBe(false);
    expect(preview.changes.length).toBeGreaterThan(0);
    const published = await publishSkillToGitRepo({
      skill,
      target,
      message: "local v3",
    });
    expect(published.pushed).toBe(true);
    const remoteHead = gitOut(tmpRoot, [
      "--git-dir",
      bare,
      "log",
      "-1",
      "--format=%s",
      "main",
    ]);
    expect(remoteHead).toBe("local v3");
  });

  it("links a remote for a plain directory skill (关联远端)", async () => {
    const plainDir = path.join(libraryDir, "plain-repo");
    const skillId = "skill-plain-1";
    insertPlainSkillRow(skillId, plainDir);

    const newBare = path.join(tmpRoot, "plain-origin.git");
    run(tmpRoot, ["init", "--bare", "-b", "main", newBare]);
    // The remote needs at least one commit on main for the link flow.
    // 远端 main 至少要有一个提交，关联流程才能完成。
    const seedWork = path.join(tmpRoot, "plain-seed");
    fs.mkdirSync(seedWork, { recursive: true });
    run(seedWork, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(seedWork, "README.md"), "plain origin seed\n");
    run(seedWork, ["add", "."]);
    run(seedWork, [
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-m",
      "seed",
    ]);
    run(seedWork, ["remote", "add", "origin", newBare]);
    run(seedWork, ["push", "-q", "origin", "main"]);

    const result = await linkSkillLibraryRemote(db, skillId, {
      url: newBare,
      branch: "main",
    });
    expect(result.ok).toBe(true);
    // The plain directory became a git repo bound to the new remote.
    // 普通目录已成为绑定新远端的 git 仓库。
    run(plainDir, ["fetch", "origin"]);
    expect(gitOut(plainDir, ["remote", "get-url", "origin"])).toBe(newBare);
    const row = db
      .prepare(`SELECT repo_kind FROM skills WHERE id = ?`)
      .get(skillId) as { repo_kind: string };
    expect(row.repo_kind).toBe("git");
  });
});
