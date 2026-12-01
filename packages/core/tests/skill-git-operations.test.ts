import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  readGitRepoState,
  fetchRemote,
  fastForwardUpdate,
  publishWorkingTree,
  SkillGitPublishError,
  classifyGitPushFailure,
  type GitRepoContext,
} from "../src/skill-library/skill-git-operations";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore", env: gitEnv() });
}

function gitEnv(): NodeJS.ProcessEnv {
  return { ...process.env, HOME: os.tmpdir() };
}

function seedAndPush(
  root: string,
  repoName: string,
  files: Record<string, string>,
  message: string = "seed",
): { bare: string; work: string } {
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
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", message]);
  run(work, ["remote", "add", "origin", bare]);
  run(work, ["push", "-q", "origin", branchOf(work)]);
  return { bare, work };
}

function branchOf(work: string): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: work,
    encoding: "utf8",
  }).trim();
}

function commitFile(work: string, relative: string, content: string): void {
  const target = path.join(work, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  run(work, ["add", "."]);
  run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "update"]);
  run(work, ["push", "-q", "origin", "main"]);
}

function makeContext(repoDir: string): GitRepoContext {
  return { repoDir, env: gitEnv() };
}

describe("skill git operations", () => {
  let root: string;
  let bare: string;
  let remoteWork: string;
  let cloneDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-git-ops-"));
    const seeded = seedAndPush(root, "origin-skill", {
      "SKILL.md": "---\nname: git-skill\n---\n\nv1\n",
    });
    bare = seeded.bare;
    remoteWork = seeded.work;
    cloneDir = path.join(root, "library", "origin-skill");
    fs.mkdirSync(path.dirname(cloneDir), { recursive: true });
    execFileSync(
      "git",
      ["clone", "--", bare, cloneDir],
      { stdio: "ignore", env: gitEnv() },
    );
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reads a clean state: branch, ahead/behind, dirty count", async () => {
    const state = await readGitRepoState(makeContext(cloneDir));
    expect(state).toMatchObject({
      branch: "main",
      ahead: 0,
      behind: 0,
      dirtyCount: 0,
      headCommit: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
  });

  it("reports local modifications without contacting the remote", async () => {
    fs.writeFileSync(path.join(cloneDir, "SKILL.md"), "edited\n");
    const state = await readGitRepoState(makeContext(cloneDir));
    expect(state.dirtyCount).toBe(1);
  });

  it("check-update reports up-to-date when remote has not moved", async () => {
    const result = await fetchRemote(makeContext(cloneDir));
    expect(result).toMatchObject({ status: "up-to-date", behind: 0 });
  });

  it("check-update reports update-available after a remote commit", async () => {
    commitFile(remoteWork, "SKILL.md", "v2\n");
    const result = await fetchRemote(makeContext(cloneDir));
    expect(result.status).toBe("update-available");
    expect(result.behind).toBeGreaterThan(0);
  });

  it("fast-forward updates the working tree and clears behind", async () => {
    commitFile(remoteWork, "SKILL.md", "v2\n");
    const update = await fastForwardUpdate(makeContext(cloneDir));
    expect(update.status).toBe("updated");
    expect(fs.readFileSync(path.join(cloneDir, "SKILL.md"), "utf8")).toContain(
      "v2",
    );
    const state = await readGitRepoState(makeContext(cloneDir));
    expect(state.behind).toBe(0);
  });

  it("refuses fast-forward when local modifications conflict", async () => {
    fs.writeFileSync(path.join(cloneDir, "SKILL.md"), "local edit\n");
    commitFile(remoteWork, "SKILL.md", "remote v2\n");
    const update = await fastForwardUpdate(makeContext(cloneDir));
    expect(update.status).toBe("local-changes-conflict");
    // The working tree stays untouched.
    expect(fs.readFileSync(path.join(cloneDir, "SKILL.md"), "utf8")).toBe(
      "local edit\n",
    );
  });

  it("reports diverged when local commits and remote both moved", async () => {
    fs.writeFileSync(path.join(cloneDir, "local.md"), "local\n");
    run(cloneDir, ["add", "."]);
    run(cloneDir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "local"]);
    commitFile(remoteWork, "other.md", "remote\n");

    const update = await fastForwardUpdate(makeContext(cloneDir));
    expect(update.status).toBe("diverged");
  });

  it("reports source-unavailable when the remote is unreachable", async () => {
    const broken = path.join(root, "broken-clone");
    execFileSync(
      "git",
      ["clone", "--", bare, broken],
      { stdio: "ignore", env: gitEnv() },
    );
    // Point origin at a missing path.
    run(broken, ["remote", "remove", "origin"]);
    run(broken, ["remote", "add", "origin", path.join(root, "gone.git")]);
    const result = await fetchRemote(makeContext(broken));
    expect(result.status).toBe("source-unavailable");
    void result;
  });
});

describe("publishWorkingTree", () => {
  let root: string;
  let bare: string;
  let remoteWork: string;
  let repoDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-git-publish-"));
    const bareWork = path.join(root, "seed");
    fs.mkdirSync(bareWork, { recursive: true });
    const barePath = path.join(root, "origin-skill.git");
    run(root, ["init", "--bare", "-b", "main", barePath]);
    run(bareWork, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(bareWork, "SKILL.md"), "v1\n");
    run(bareWork, ["add", "."]);
    run(bareWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]);
    run(bareWork, ["remote", "add", "origin", barePath]);
    run(bareWork, ["push", "-q", "origin", "main"]);
    bare = barePath;
    remoteWork = bareWork;
    repoDir = path.join(root, "library", "origin-skill");
    fs.mkdirSync(path.dirname(repoDir), { recursive: true });
    execFileSync("git", ["clone", "--", bare, repoDir], {
      stdio: "ignore",
      env: gitEnv(),
    });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function bareMainSha(): string {
    return execFileSync("git", ["rev-parse", "main"], {
      cwd: bare,
      encoding: "utf8",
    }).trim();
  }

  it("commits and pushes the dirty working tree", async () => {
    fs.writeFileSync(path.join(repoDir, "SKILL.md"), "v2 local\n");
    const result = await publishWorkingTree(makeContext(repoDir), {
      message: "Update from AgentsHub",
    });
    expect(result.status).toBe("pushed");
    expect(result.commitSha).toBe(bareMainSha());
    // The remote actually received the change.
    const show = execFileSync(
      "git",
      ["show", `main:SKILL.md`],
      { cwd: bare, encoding: "utf8" },
    );
    expect(show).toBe("v2 local\n");
    const state = await readGitRepoState(makeContext(repoDir));
    expect(state.dirtyCount).toBe(0);
  });

  it("commits only the requested sub-directory in a collection repo", async () => {
    fs.mkdirSync(path.join(repoDir, "skills", "alpha"), { recursive: true });
    fs.mkdirSync(path.join(repoDir, "skills", "beta"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "skills", "alpha", "SKILL.md"), "alpha v1\n");
    fs.writeFileSync(path.join(repoDir, "skills", "beta", "SKILL.md"), "beta v1\n");
    run(repoDir, ["add", "."]);
    run(repoDir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "split"]);
    run(repoDir, ["push", "-q", "origin", "main"]);

    fs.writeFileSync(path.join(repoDir, "skills", "alpha", "SKILL.md"), "alpha v2\n");
    fs.writeFileSync(path.join(repoDir, "README.md"), "scratch, not for commit\n");

    const result = await publishWorkingTree(makeContext(repoDir), {
      subDirectory: "skills/alpha",
    });
    expect(result.status).toBe("pushed");
    // Remote only gained the alpha subtree change.
    const remoteAlpha = execFileSync(
      "git",
      ["show", "main:skills/alpha/SKILL.md"],
      { cwd: bare, encoding: "utf8" },
    );
    expect(remoteAlpha).toBe("alpha v2\n");
    expect(() =>
      execFileSync("git", ["show", "main:README.md"], { cwd: bare, encoding: "utf8" }),
    ).toThrowError();
    // The scratch file stays uncommitted in the working tree.
    const state = await readGitRepoState(makeContext(repoDir));
    expect(state.dirtyCount).toBe(1);
  });

  it("skips commit and push when the subtree is clean", async () => {
    const before = bareMainSha();
    const result = await publishWorkingTree(makeContext(repoDir), {});
    expect(result.status).toBe("nothing-to-commit");
    expect(bareMainSha()).toBe(before);
  });

  it("reports NON_FAST_FORWARD when the remote moved ahead", async () => {
    commitFile(remoteWork, "SKILL.md", "remote v2\n");
    fs.writeFileSync(path.join(repoDir, "SKILL.md"), "local v2\n");
    await expect(
      publishWorkingTree(makeContext(repoDir), {}),
    ).rejects.toMatchObject({ code: "NON_FAST_FORWARD" });
    // Local commit survives; the user decides how to reconcile.
    const state = await readGitRepoState(makeContext(repoDir));
    expect(state.ahead).toBe(1);
  });

  it("classifies push failures", () => {
    expect(
      classifyGitPushFailure("! [rejected] main -> main (non-fast-forward)"),
    ).toBe("NON_FAST_FORWARD");
    expect(
      classifyGitPushFailure("! [rejected] HEAD -> main (fetch first)"),
    ).toBe("NON_FAST_FORWARD");
    expect(
      classifyGitPushFailure("fatal: Authentication failed for 'https://x'"),
    ).toBe("AUTH_FAILED");
    expect(classifyGitPushFailure("remote: internal server error")).toBe(
      "PUSH_FAILED",
    );
    expect(
      new SkillGitPublishError("PUSH_FAILED", "boom").code,
    ).toBe("PUSH_FAILED");
  });
});
