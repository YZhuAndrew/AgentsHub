import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  previewSkillRepoPublish,
  publishSkillToGitRepo,
  type SkillRepoPublishGitTarget,
} from "../../../src/main/services/skill-repo-publish";

let tmpRoot: string;
let bare: string;
let remoteWork: string;
let repoDir: string;

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function gitOutput(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function seedRemote(): void {
  bare = path.join(tmpRoot, "origin.git");
  run(tmpRoot, ["init", "--bare", "-b", "main", bare]);
  remoteWork = path.join(tmpRoot, "seed");
  fs.mkdirSync(remoteWork);
  run(remoteWork, ["init", "-b", "main"]);
  fs.writeFileSync(path.join(remoteWork, "SKILL.md"), "remote v1\n");
  run(remoteWork, ["add", "."]);
  run(remoteWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]);
  run(remoteWork, ["remote", "add", "origin", bare]);
  run(remoteWork, ["push", "-q", "origin", "main"]);
}

function cloneRepoUnit(): string {
  const unit = path.join(tmpRoot, "library", "writer-repo");
  fs.mkdirSync(path.dirname(unit), { recursive: true });
  execFileSync("git", ["clone", "--", bare, unit]);
  return unit;
}

function makeSkillDir(unit: string, sub?: string): string {
  const dir = sub ? path.join(unit, ...sub.split("/")) : unit;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function makeTarget(
  unit: string,
  skillDir: string,
  options: { sub?: string; branch?: string; remoteUrl?: string } = {},
): SkillRepoPublishGitTarget {
  return {
    localDir: skillDir,
    repoDir: unit,
    subDirectory: options.sub ?? "",
    ...(options.branch ? { branch: options.branch } : {}),
    ...(options.remoteUrl !== undefined
      ? { remoteUrl: options.remoteUrl }
      : {}),
  };
}

const SKILL = { id: "skill-1", name: "writer" } as const;

beforeEach(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-repo-publish-"));
  seedRemote();
  repoDir = cloneRepoUnit();
});

afterEach(async () => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function listTmpPublishLeftovers(): string[] {
  return fs.readdirSync(os.tmpdir()).filter((name) =>
    name.startsWith("prompthub-skill-publish-"),
  );
}

describe("previewSkillRepoPublish (in place)", () => {
  it("reports working-tree changes without cloning or writing the remote", async () => {
    const skillDir = makeSkillDir(repoDir);
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "local v2\n");
    const before = gitOutput(bare, ["rev-parse", "main"]);

    const preview = await previewSkillRepoPublish({
      skill: SKILL,
      target: makeTarget(repoDir, skillDir, { remoteUrl: bare }),
    });

    expect(preview).toMatchObject({
      skillId: "skill-1",
      upToDate: false,
      branch: "main",
    });
    expect(preview.changes).toEqual([{ path: "SKILL.md", status: "modified" }]);
    // No clone, no fetch: the remote ref is untouched and no temp
    // publish directory was ever created.
    // 无克隆、无 fetch：远端 ref 不动，也从未创建临时发布目录。
    expect(gitOutput(bare, ["rev-parse", "main"])).toBe(before);
    expect(listTmpPublishLeftovers()).toEqual([]);
  });

  it("reports upToDate for a clean tree", async () => {
    const skillDir = makeSkillDir(repoDir);
    const preview = await previewSkillRepoPublish({
      skill: SKILL,
      target: makeTarget(repoDir, skillDir),
    });
    expect(preview.upToDate).toBe(true);
    expect(preview.changes).toEqual([]);
    expect(preview.baseCommitSha).toBe(gitOutput(repoDir, ["rev-parse", "HEAD"]));
  });

  it("scopes the change list to the collection-repo sub-skill", async () => {
    fs.mkdirSync(path.join(repoDir, "skills", "writer"), { recursive: true });
    fs.mkdirSync(path.join(repoDir, "skills", "other"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "skills", "writer", "SKILL.md"), "w1\n");
    fs.writeFileSync(path.join(repoDir, "skills", "other", "SKILL.md"), "o1\n");
    run(repoDir, ["add", "."]);
    run(repoDir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "split"]);

    fs.writeFileSync(path.join(repoDir, "skills", "writer", "SKILL.md"), "w2\n");
    fs.writeFileSync(path.join(repoDir, "skills", "other", "SKILL.md"), "o2\n");

    const skillDir = path.join(repoDir, "skills", "writer");
    const preview = await previewSkillRepoPublish({
      skill: SKILL,
      target: makeTarget(repoDir, skillDir, { sub: "skills/writer" }),
    });
    expect(preview.changes).toEqual([
      { path: "skills/writer/SKILL.md", status: "modified" },
    ]);
  });

  it("rejects a missing local directory before reading git state", async () => {
    await expect(
      previewSkillRepoPublish({
        skill: SKILL,
        target: makeTarget(repoDir, path.join(tmpRoot, "gone")),
      }),
    ).rejects.toMatchObject({ code: "LOCAL_DIR_MISSING" });
  });
});

describe("publishSkillToGitRepo (in place)", () => {
  it("commits and pushes the dirty working tree from the skill directory", async () => {
    const skillDir = makeSkillDir(repoDir);
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "local v2\n");
    fs.writeFileSync(path.join(skillDir, "notes.md"), "new file\n");

    const result = await publishSkillToGitRepo({
      skill: SKILL,
      target: makeTarget(repoDir, skillDir, { remoteUrl: bare }),
    });

    expect(result.pushed).toBe(true);
    expect(result.branch).toBe("main");
    expect(result.commitSha).toBe(gitOutput(bare, ["rev-parse", "main"]));
    // The remote actually received the new content.
    const shown = execFileSync("git", ["show", "main:notes.md"], {
      cwd: bare,
      encoding: "utf8",
    });
    expect(shown).toBe("new file\n");
    expect(gitOutput(repoDir, ["status", "--porcelain"])).toBe("");
  });

  it("commits only the requested sub-skill in a collection repo", async () => {
    fs.mkdirSync(path.join(repoDir, "skills", "writer"), { recursive: true });
    fs.mkdirSync(path.join(repoDir, "skills", "other"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "skills", "writer", "SKILL.md"), "w1\n");
    fs.writeFileSync(path.join(repoDir, "skills", "other", "SKILL.md"), "o1\n");
    run(repoDir, ["add", "."]);
    run(repoDir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "split"]);

    fs.writeFileSync(path.join(repoDir, "skills", "writer", "SKILL.md"), "w2\n");
    fs.writeFileSync(path.join(repoDir, "skills", "other", "SKILL.md"), "o2\n");

    const skillDir = path.join(repoDir, "skills", "writer");
    const result = await publishSkillToGitRepo({
      skill: SKILL,
      target: makeTarget(repoDir, skillDir, { sub: "skills/writer" }),
    });
    expect(result.pushed).toBe(true);
    const remoteWriter = execFileSync(
      "git",
      ["show", "main:skills/writer/SKILL.md"],
      { cwd: bare, encoding: "utf8" },
    );
    expect(remoteWriter).toBe("w2\n");
    // The sibling skill's change is NOT pushed.
    const remoteOther = execFileSync(
      "git",
      ["show", "main:skills/other/SKILL.md"],
      { cwd: bare, encoding: "utf8" },
    );
    expect(remoteOther).toBe("o1\n");
  });

  it("skips commit and push when there is nothing to commit", async () => {
    const skillDir = makeSkillDir(repoDir);
    const before = gitOutput(bare, ["rev-parse", "main"]);
    const result = await publishSkillToGitRepo({
      skill: SKILL,
      target: makeTarget(repoDir, skillDir),
    });
    expect(result.pushed).toBe(false);
    expect(result.commitSha).toBe(before);
    expect(gitOutput(bare, ["rev-parse", "main"])).toBe(before);
  });

  it("maps a rejected non-fast-forward push to NON_FAST_FORWARD", async () => {
    const skillDir = makeSkillDir(repoDir);
    fs.writeFileSync(path.join(remoteWork, "SKILL.md"), "remote v2\n");
    run(remoteWork, ["add", "."]);
    run(remoteWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "r2"]);
    run(remoteWork, ["push", "-q", "origin", "main"]);
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "local v2\n");

    await expect(
      publishSkillToGitRepo({
        skill: SKILL,
        target: makeTarget(repoDir, skillDir, { remoteUrl: bare }),
      }),
    ).rejects.toMatchObject({ code: "NON_FAST_FORWARD" });
    // The local commit survives for the user to reconcile.
    expect(gitOutput(repoDir, ["rev-list", "--count", "origin/main..main"])).toBe(
      "1",
    );
  });

  it("propagates a PUSH_FAILED rejection from an unreachable origin", async () => {
    const skillDir = makeSkillDir(repoDir);
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "local v2\n");
    run(repoDir, ["remote", "set-url", "origin", path.join(tmpRoot, "vanished.git")]);

    await expect(
      publishSkillToGitRepo({
        skill: SKILL,
        target: makeTarget(repoDir, skillDir, { remoteUrl: path.join(tmpRoot, "vanished.git") }),
      }),
    ).rejects.toMatchObject({ code: "PUSH_FAILED" });
  });
});
