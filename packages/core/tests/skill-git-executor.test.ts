import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  GitExecutionError,
  cloneRepo,
  gitAvailable,
  runGit,
} from "../src/skill-library/skill-git-executor";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function seedSourceRepo(sourceDir: string, bareDir: string): void {
  fs.mkdirSync(sourceDir, { recursive: true });
  run(sourceDir, ["init", "-b", "main"]);
  fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# seed\n");
  run(sourceDir, ["add", "."]);
  run(sourceDir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]);
  run(sourceDir, ["remote", "add", "origin", bareDir]);
  run(sourceDir, ["push", "-q", "origin", "main"]);
}

describe("skill git executor", () => {
  let root: string;
  let bareDir: string;
  let sourceDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-git-exec-"));
    bareDir = path.join(root, "origin.git");
    run(root, ["init", "--bare", "-b", "main", bareDir]);
    sourceDir = path.join(root, "seed");
    seedSourceRepo(sourceDir, bareDir);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reports git availability", () => {
    expect(gitAvailable()).toBe(true);
  });

  it("clones a repository and preserves .git", async () => {
    const target = path.join(root, "clone-a");
    const result = await cloneRepo({
      url: bareDir,
      targetPath: target,
      env: { HOME: root },
    });
    expect(fs.existsSync(path.join(target, ".git"))).toBe(true);
    expect(fs.readFileSync(path.join(target, "SKILL.md"), "utf8")).toBe(
      "# seed\n",
    );
    expect(result.branch).toBe("main");
  });

  it("clones a specific branch", async () => {
    run(sourceDir, ["checkout", "-b", "dev"]);
    fs.writeFileSync(path.join(sourceDir, "dev.md"), "dev\n");
    run(sourceDir, ["add", "."]);
    run(sourceDir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "dev"]);
    run(sourceDir, ["push", "-q", "origin", "dev"]);
    const target = path.join(root, "clone-b");
    const result = await cloneRepo({
      url: bareDir,
      targetPath: target,
      branch: "dev",
      env: { HOME: root },
    });
    expect(result.branch).toBe("dev");
    expect(fs.existsSync(path.join(target, "dev.md"))).toBe(true);
  });

  it("runs a passthrough command with stdout", async () => {
    const result = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: sourceDir,
      env: { HOME: root },
    });
    expect(result.stdout.trim()).toBe("main");
  });

  it("throws a sanitized GitExecutionError on failure", async () => {
    // Inject a credential into the remote so we can assert it never leaks.
    const credUrl = "https://user:supersecret-token@github.com/o/r.git";
    run(sourceDir, ["remote", "set-url", "origin", credUrl]);
    try {
      await runGit(["fetch", "origin"], { cwd: sourceDir, env: { HOME: root } });
      expect.unreachable("fetch against a fake host must fail");
    } catch (error) {
      expect(error).toBeInstanceOf(GitExecutionError);
      const message = (error as GitExecutionError).message;
      expect(message).not.toContain("supersecret-token");
    } finally {
      run(sourceDir, ["remote", "set-url", "origin", bareDir]);
    }
  });

  it("aborts when the total timeout expires", async () => {
    const started = Date.now();
    await expect(
      runGit(
        ["ls-remote", "https://invalid.invalid/skill-git-exec-probe.git"],
        { cwd: root, env: { HOME: root }, timeoutMs: 500 },
      ),
    ).rejects.toBeInstanceOf(GitExecutionError);
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});
