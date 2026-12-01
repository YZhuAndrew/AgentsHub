import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  linkSkillDirectoryToRemote,
  type GitRepoContext,
} from "../src/skill-library/skill-git-operations";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore", env: gitEnv() });
}

function gitEnv(): NodeJS.ProcessEnv {
  return { ...process.env, HOME: os.tmpdir() };
}

function gitOutput(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: gitEnv() });
}

/** Seed a bare remote with one branch and return its path. */
function seedBareRemote(
  root: string,
  name: string,
  files: Record<string, string>,
): { bare: string; work: string } {
  const bare = path.join(root, `${name}.git`);
  run(root, ["init", "--bare", "-b", "main", bare]);
  const work = path.join(root, `seed-${name}`);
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
  return { bare, work };
}

function makeContext(repoDir: string): GitRepoContext {
  return { repoDir, env: gitEnv() };
}

describe("linkSkillDirectoryToRemote", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-link-remote-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("links a plain directory keeping existing files byte-identical", async () => {
    const { bare } = seedBareRemote(root, "adopt-skill", {
      "SKILL.md": "---\nname: adopt\n---\n\nremote v1\n",
      "references/api.md": "remote reference\n",
    });
    const dir = path.join(root, "library", "adopt-skill");
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.mkdirSync(dir);
    // The user already edited SKILL.md locally; linking must not touch it.
    fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: adopt\n---\n\nlocal edit\n");
    fs.writeFileSync(path.join(dir, "local-notes.md"), "local only\n");

    const result = await linkSkillDirectoryToRemote(makeContext(dir), {
      url: bare,
    });

    expect(result.status).toBe("linked");
    expect(result.branch).toBe("main");
    expect(
      fs.readFileSync(path.join(dir, "SKILL.md"), "utf8"),
    ).toBe("---\nname: adopt\n---\n\nlocal edit\n");
    expect(fs.readFileSync(path.join(dir, "local-notes.md"), "utf8")).toBe(
      "local only\n",
    );
    // The remote reference (missing locally) is restored.
    expect(
      fs.readFileSync(path.join(dir, "references/api.md"), "utf8"),
    ).toBe("remote reference\n");
    // HEAD is aligned with the remote and upstream is tracked.
    expect(gitOutput(dir, ["rev-parse", "HEAD"])).toBe(
      gitOutput(bare, ["rev-parse", "main"]),
    );
    expect(gitOutput(dir, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]).trim())
      .toBe("origin/main");
  });

  it("adopts the remote default branch when none is given", async () => {
    const { bare } = seedBareRemote(root, "default-branch", {
      "SKILL.md": "---\nname: db\n---\n",
    });
    const dir = path.join(root, "plain");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: db\n---\n");

    const result = await linkSkillDirectoryToRemote(makeContext(dir), {
      url: bare,
    });

    expect(result.status).toBe("linked");
    expect(result.branch).toBe("main");
    expect(fs.existsSync(path.join(dir, ".git"))).toBe(true);
  });

  it("honors an explicit branch other than the remote default", async () => {
    const bare = path.join(root, "branches.git");
    run(root, ["init", "--bare", "-b", "main", bare]);
    const work = path.join(root, "seed-branches");
    fs.mkdirSync(work, { recursive: true });
    run(work, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(work, "SKILL.md"), "main\n");
    run(work, ["add", "."]);
    run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "main"]);
    run(work, ["remote", "add", "origin", bare]);
    run(work, ["push", "-q", "origin", "main"]);
    run(work, ["checkout", "-q", "-b", "dev"]);
    fs.writeFileSync(path.join(work, "SKILL.md"), "dev\n");
    run(work, ["add", "."]);
    run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "dev"]);
    run(work, ["push", "-q", "origin", "dev"]);

    const dir = path.join(root, "plain");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SKILL.md"), "dev-ish\n");

    const result = await linkSkillDirectoryToRemote(makeContext(dir), {
      url: bare,
      branch: "dev",
    });
    expect(result.branch).toBe("dev");
    expect(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8")).toBe("dev-ish\n");
  });

  it("removes the created .git when the fetch fails and stays retryable", async () => {
    const { bare } = seedBareRemote(root, "retry-skill", {
      "SKILL.md": "---\nname: retry\n---\n",
    });
    const dir = path.join(root, "library", "retry-skill");
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: retry\n---\n");

    const broken = path.join(root, "gone.git");
    const failed = await linkSkillDirectoryToRemote(makeContext(dir), {
      url: broken,
    });
    expect(failed.status).toBe("fetch-failed");
    // No half-linked repository is left behind.
    expect(fs.existsSync(path.join(dir, ".git"))).toBe(false);
    expect(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8")).toBe(
      "---\nname: retry\n---\n",
    );

    // The same directory links successfully against the real remote.
    const retry = await linkSkillDirectoryToRemote(makeContext(dir), {
      url: bare,
    });
    expect(retry.status).toBe("linked");
    expect(fs.existsSync(path.join(dir, ".git"))).toBe(true);
  });

  it("refuses to link a directory that already is a git repository", async () => {
    const { bare, work } = seedBareRemote(root, "already-git", {
      "SKILL.md": "---\nname: already\n---\n",
    });
    const failed = await linkSkillDirectoryToRemote(makeContext(work), {
      url: bare,
    });
    expect(failed.status).toBe("already-git");
  });

  it("restores only missing files and never overwrites conflicting ones", async () => {
    const { bare } = seedBareRemote(root, "mixed-tree", {
      "SKILL.md": "---\nname: mixed\n---\n\nremote\n",
      "assets/logo.txt": "remote logo\n",
      "docs/guide.md": "remote guide\n",
    });
    const dir = path.join(root, "plain");
    fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
    fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: mixed\n---\n\nlocal\n");
    fs.writeFileSync(path.join(dir, "assets/logo.txt"), "local logo\n");

    await linkSkillDirectoryToRemote(makeContext(dir), { url: bare });

    expect(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8")).toBe(
      "---\nname: mixed\n---\n\nlocal\n",
    );
    expect(fs.readFileSync(path.join(dir, "assets/logo.txt"), "utf8")).toBe(
      "local logo\n",
    );
    expect(fs.readFileSync(path.join(dir, "docs/guide.md"), "utf8")).toBe(
      "remote guide\n",
    );
  });
});
