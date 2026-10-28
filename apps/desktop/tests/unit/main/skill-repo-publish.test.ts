import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  classifyRepoPublishPushError,
  computeRepoPublishFileChanges,
  previewSkillRepoPublish,
  publishSkillToGitRepo,
  resolveSkillPublishTarget,
  SkillRepoPublishError,
  type RepoPublishDependencies,
} from "../../../src/main/services/skill-repo-publish";

let tmpRoot: string;

async function writeTree(root: string, files: Record<string, string>) {
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(root, relativePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf8");
  }
}

async function listPaths(root: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else {
        out.push(path.relative(root, full));
      }
    }
  }
  await walk(root);
  return out.sort();
}

const GITHUB_SKILL = {
  id: "skill-1",
  name: "writer",
  source_url: "https://github.com/YZhu/Skills/tree/main/skills/writer",
  source_branch: "main",
  source_directory: "skills/writer",
} as const;

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "skill-repo-publish-"));
});

afterEach(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

describe("resolveSkillPublishTarget", () => {
  it("parses repository, branch and directory from a github tree source", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await fs.mkdir(localDir, { recursive: true });
    const target = resolveSkillPublishTarget(GITHUB_SKILL, localDir);
    expect(target).toEqual({
      repositoryUrl: "https://github.com/YZhu/Skills",
      branch: "main",
      directory: "skills/writer",
      localDir,
    });
  });

  it("rejects a non-github source_url", () => {
    expect(() =>
      resolveSkillPublishTarget(
        { ...GITHUB_SKILL, source_url: "https://gitlab.com/a/b" },
        tmpRoot,
      ),
    ).toThrowError(/SOURCE_NOT_GITHUB/);
  });

  it("rejects a missing source_url", () => {
    expect(() =>
      resolveSkillPublishTarget(
        { ...GITHUB_SKILL, source_url: undefined },
        tmpRoot,
      ),
    ).toThrowError(SkillRepoPublishError);
  });

  it("rejects directory traversal in source_directory", () => {
    const localDir = path.join(tmpRoot, "writer");
    expect(() =>
      resolveSkillPublishTarget(
        { ...GITHUB_SKILL, source_directory: "../escape" },
        localDir,
      ),
    ).toThrowError(/INVALID_DIRECTORY/);
  });

  it("rejects an invalid branch ref", () => {
    const localDir = path.join(tmpRoot, "writer");
    expect(() =>
      resolveSkillPublishTarget({ ...GITHUB_SKILL, source_branch: ".." }, localDir),
    ).toThrowError(/INVALID_BRANCH/);
  });

  it("rejects a relative local directory", () => {
    expect(() =>
      resolveSkillPublishTarget(GITHUB_SKILL, "relative/writer"),
    ).toThrowError(/LOCAL_DIR_MISSING/);
  });
});

describe("computeRepoPublishFileChanges", () => {
  it("reports added, modified and deleted files", async () => {
    const localRoot = path.join(tmpRoot, "local");
    const remoteRoot = path.join(tmpRoot, "remote");
    await writeTree(localRoot, {
      "SKILL.md": "local v2",
      "docs/new.md": "new file",
      "docs/keep.md": "same",
    });
    await writeTree(remoteRoot, {
      "SKILL.md": "remote v1",
      "docs/keep.md": "same",
      "docs/old.md": "obsolete",
    });
    const changes = await computeRepoPublishFileChanges(localRoot, remoteRoot);
    expect(changes).toEqual([
      { path: "SKILL.md", status: "modified" },
      { path: "docs/new.md", status: "added" },
      { path: "docs/old.md", status: "deleted" },
    ]);
  });

  it("ignores .git, .prompthub and .DS_Store entries", async () => {
    const localRoot = path.join(tmpRoot, "local");
    const remoteRoot = path.join(tmpRoot, "remote");
    await writeTree(localRoot, {
      "SKILL.md": "same",
      ".prompthub/meta.json": "{}",
      ".DS_Store": "junk",
    });
    await writeTree(remoteRoot, {
      "SKILL.md": "same",
      ".git/config": "[core]",
    });
    const changes = await computeRepoPublishFileChanges(localRoot, remoteRoot);
    expect(changes).toEqual([]);
  });
});

describe("previewSkillRepoPublish", () => {
  function createDeps(
    overrides: Partial<RepoPublishDependencies> = {},
  ): RepoPublishDependencies & { cloneDirs: string[] } {
    const cloneDirs: string[] = [];
    return {
      cloneDirs,
      clone: vi.fn(async (_url, destDir) => {
        cloneDirs.push(destDir);
        await writeTree(destDir, {
          "skills/writer/SKILL.md": "remote v1",
        });
      }),
      runGit: vi.fn(async (args: string[]) => {
        if (args[0] === "rev-parse" && args[1] === "HEAD") {
          return "abc123\n";
        }
        if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") {
          return "main\n";
        }
        return "";
      }),
      ...overrides,
    };
  }

  it("returns the diff against the cloned remote subtree", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, {
      "SKILL.md": "local v2",
      "docs/new.md": "new",
    });
    const deps = createDeps();
    const preview = await previewSkillRepoPublish(
      { skill: GITHUB_SKILL, localDir },
      deps,
    );
    expect(preview).toMatchObject({
      skillId: "skill-1",
      repositoryUrl: "https://github.com/YZhu/Skills",
      branch: "main",
      directory: "skills/writer",
      baseCommitSha: "abc123",
      upToDate: false,
    });
    expect(preview.changes).toEqual([
      { path: "SKILL.md", status: "modified" },
      { path: "docs/new.md", status: "added" },
    ]);
    for (const dir of deps.cloneDirs) {
      await expect(fs.stat(dir)).rejects.toThrowError();
    }
  });

  it("reports upToDate when local matches the remote subtree", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, { "SKILL.md": "remote v1" });
    const deps = createDeps();
    const preview = await previewSkillRepoPublish(
      { skill: GITHUB_SKILL, localDir },
      deps,
    );
    expect(preview.upToDate).toBe(true);
    expect(preview.changes).toEqual([]);
  });

  it("treats a missing remote subtree as all-added", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, { "SKILL.md": "brand new" });
    const deps = createDeps({
      clone: vi.fn(async (_url: string, destDir: string) => {
        deps.cloneDirs.push(destDir);
        await writeTree(destDir, { "README.md": "repo root" });
      }),
    });
    const preview = await previewSkillRepoPublish(
      { skill: GITHUB_SKILL, localDir },
      deps,
    );
    expect(preview.changes).toEqual([
      { path: "SKILL.md", status: "added" },
    ]);
  });

  it("cleans up the temp clone when the clone fails", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await fs.mkdir(localDir, { recursive: true });
    const deps = createDeps({
      clone: vi.fn(async () => {
        throw new Error("network down");
      }),
    });
    await expect(
      previewSkillRepoPublish({ skill: GITHUB_SKILL, localDir }, deps),
    ).rejects.toMatchObject({ code: "CLONE_FAILED" });
    const leftovers = await fs.readdir(os.tmpdir());
    expect(
      leftovers.filter((name) => name.startsWith("prompthub-skill-publish-")),
    ).toEqual([]);
  });

  it("rejects a missing local directory before cloning", async () => {
    const deps = createDeps();
    await expect(
      previewSkillRepoPublish(
        {
          skill: GITHUB_SKILL,
          localDir: path.join(tmpRoot, "gone"),
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "LOCAL_DIR_MISSING" });
    expect(deps.clone).not.toHaveBeenCalled();
  });
});

describe("publishSkillToGitRepo", () => {
  function createDeps(overrides: {
    clone?: RepoPublishDependencies["clone"];
    runGit?: RepoPublishDependencies["runGit"];
  } = {}): RepoPublishDependencies & {
    cloneDirs: string[];
    gitCalls: Array<{ args: string[]; cwd: string; remoteUrl?: string }>;
  } {
    const cloneDirs: string[] = [];
    const gitCalls: Array<{
      args: string[];
      cwd: string;
      remoteUrl?: string;
    }> = [];
    return {
      cloneDirs,
      gitCalls,
      clone: overrides.clone,
      runGit: async (args, cwd, options) => {
        gitCalls.push({ args, cwd, remoteUrl: options?.remoteUrl });
        return "";
      },
    };
  }

  it("mirrors local files, commits and pushes with the configured identity", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, {
      "SKILL.md": "local v2",
      "docs/new.md": "new",
    });
    const deps = createDeps({
      clone: async (_url, destDir) => {
        deps.cloneDirs.push(destDir);
        await writeTree(destDir, { "skills/writer/SKILL.md": "remote v1" });
      },
    });
    const shaByCall = new Map<string, string>();
    let callCount = 0;
    const baseRunGit = deps.runGit;
    deps.runGit = async (args, cwd, options) => {
      if (args[0] === "rev-parse" && args[1] === "HEAD") {
        callCount += 1;
        const sha = `sha-${callCount}`;
        shaByCall.set(`${callCount}`, sha);
        return `${sha}\n`;
      }
      if (args[0] === "config") {
        throw new Error("user.name not set");
      }
      if (args[0] === "status") {
        return " M skills/writer/SKILL.md\n";
      }
      return baseRunGit(args, cwd, options);
    };

    const result = await publishSkillToGitRepo(
      { skill: GITHUB_SKILL, localDir },
      deps,
    );
    expect(result).toEqual({
      skillId: "skill-1",
      commitSha: "sha-2",
      branch: "main",
      pushed: true,
    });
    const pushedCall = deps.gitCalls.find((call) => call.args[0] === "push");
    expect(pushedCall?.remoteUrl).toBe("https://github.com/YZhu/Skills");
    expect(pushedCall?.args).toContain("HEAD:refs/heads/main");
    const commitCall = deps.gitCalls.find((call) =>
      call.args.includes("commit"),
    );
    expect(commitCall).toBeDefined();
    // `git -c name=value` is a global option and must precede the subcommand.
    expect(commitCall?.args.indexOf("commit")).toBe(4);
    for (const dir of deps.cloneDirs) {
      await expect(fs.stat(dir)).rejects.toThrowError();
    }
  });

  it("uses the default commit message mentioning the skill name", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, { "SKILL.md": "local v2" });
    const deps = createDeps({
      clone: async (_url, destDir) => {
        deps.cloneDirs.push(destDir);
        await writeTree(destDir, { "skills/writer/SKILL.md": "remote v1" });
      },
    });
    const baseRunGit = deps.runGit;
    deps.runGit = async (args, cwd, options) => {
      if (args[0] === "config") throw new Error("unset");
      if (args[0] === "status") return "M skills/writer/SKILL.md\n";
      if (args[0] === "rev-parse") return "sha-x\n";
      return baseRunGit(args, cwd, options);
    };
    await publishSkillToGitRepo({ skill: GITHUB_SKILL, localDir }, deps);
    const commitCall = deps.gitCalls.find((call) =>
      call.args.includes("commit"),
    );
    const messageIndex = commitCall?.args.indexOf("-m") ?? -1;
    expect(messageIndex).toBeGreaterThan(-1);
    expect(commitCall?.args[messageIndex + 1]).toContain("writer");
  });

  it("skips commit and push when there is nothing to commit", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, { "SKILL.md": "same" });
    const deps = createDeps({
      clone: async (_url, destDir) => {
        deps.cloneDirs.push(destDir);
        await writeTree(destDir, { "skills/writer/SKILL.md": "same" });
      },
    });
    const baseRunGit = deps.runGit;
    deps.runGit = async (args, cwd, options) => {
      if (args[0] === "config") throw new Error("unset");
      if (args[0] === "status") return "";
      if (args[0] === "rev-parse") return "base-sha\n";
      return baseRunGit(args, cwd, options);
    };
    const result = await publishSkillToGitRepo(
      { skill: GITHUB_SKILL, localDir },
      deps,
    );
    expect(result.pushed).toBe(false);
    expect(result.commitSha).toBe("base-sha");
    expect(deps.gitCalls.some((call) => call.args[0] === "push")).toBe(false);
    expect(deps.gitCalls.some((call) => call.args[0] === "commit")).toBe(false);
  });

  it("maps a non-fast-forward rejection to NON_FAST_FORWARD and cleans up", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, { "SKILL.md": "local v2" });
    const deps = createDeps({
      clone: async (_url, destDir) => {
        deps.cloneDirs.push(destDir);
        await writeTree(destDir, { "skills/writer/SKILL.md": "remote v1" });
      },
    });
    const baseRunGit = deps.runGit;
    deps.runGit = async (args, cwd, options) => {
      if (args[0] === "config") throw new Error("unset");
      if (args[0] === "status") return "M skills/writer/SKILL.md\n";
      if (args[0] === "rev-parse") return "sha\n";
      if (args[0] === "push") {
        throw new Error(
          "To https://github.com/YZhu/Skills\n ! [rejected] main -> main (non-fast-forward)",
        );
      }
      return baseRunGit(args, cwd, options);
    };
    await expect(
      publishSkillToGitRepo({ skill: GITHUB_SKILL, localDir }, deps),
    ).rejects.toMatchObject({ code: "NON_FAST_FORWARD" });
    for (const dir of deps.cloneDirs) {
      await expect(fs.stat(dir)).rejects.toThrowError();
    }
  });

  it("maps an authentication rejection to AUTH_FAILED", async () => {
    const localDir = path.join(tmpRoot, "writer");
    await writeTree(localDir, { "SKILL.md": "local v2" });
    const deps = createDeps({
      clone: async (_url, destDir) => {
        deps.cloneDirs.push(destDir);
        await writeTree(destDir, { "skills/writer/SKILL.md": "remote v1" });
      },
    });
    const baseRunGit = deps.runGit;
    deps.runGit = async (args, cwd, options) => {
      if (args[0] === "config") throw new Error("unset");
      if (args[0] === "status") return "M skills/writer/SKILL.md\n";
      if (args[0] === "rev-parse") return "sha\n";
      if (args[0] === "push") {
        throw new Error(
          "remote: Invalid username or password.\nfatal: Authentication failed",
        );
      }
      return baseRunGit(args, cwd, options);
    };
    await expect(
      publishSkillToGitRepo({ skill: GITHUB_SKILL, localDir }, deps),
    ).rejects.toMatchObject({ code: "AUTH_FAILED" });
  });
});

describe("classifyRepoPublishPushError", () => {
  it("classifies known push failures", () => {
    expect(
      classifyRepoPublishPushError("! [rejected] main (non-fast-forward)"),
    ).toBe("NON_FAST_FORWARD");
    expect(classifyRepoPublishPushError("fatal: Authentication failed")).toBe(
      "AUTH_FAILED",
    );
    expect(classifyRepoPublishPushError("remote: internal error")).toBe(
      "PUSH_FAILED",
    );
  });
});
