import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  discoverSkillLibrary,
  type SkillLibraryPick,
} from "../src/skill-library/skill-library-discovery";
import type { SkillLibraryRoot } from "@agentshub/shared/types";
import { afterEach, describe, expect, it } from "vitest";

const cleanups: Array<() => void> = [];

function makeRoot(name: string): { root: SkillLibraryRoot; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `skill-disc-${name}-`));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return {
    root: { id: `lib_${name}`, path: dir, addedAt: "2026-11-30" },
    dir,
  };
}

function writeSkillMd(
  dir: string,
  relative: string,
  frontmatter: string,
): string {
  const skillDir = path.join(dir, relative);
  fs.mkdirSync(skillDir, { recursive: true });
  const skillMdPath = path.join(skillDir, "SKILL.md");
  fs.writeFileSync(
    skillMdPath,
    frontmatter === ""
      ? "# no frontmatter\n\nbody\n"
      : `---\n${frontmatter}\n---\n\n# body\n`,
  );
  return skillMdPath;
}

interface TreeSnapshot {
  files: Map<string, string>;
  names: string[];
}
function snapshotTree(dir: string): TreeSnapshot {
  const files = new Map<string, string>();
  const names: string[] = [];
  const walk = (current: string, prefix: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      names.push(`${entry.isSymbolicLink() ? "l" : entry.isDirectory() ? "d" : "f"}:${relative}`);
      const full = path.join(current, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        walk(full, relative);
      } else if (entry.isFile() && !entry.isSymbolicLink()) {
        files.set(relative, fs.readFileSync(full, "utf8"));
      }
    }
  };
  walk(dir, "");
  return { files, names };
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("discoverSkillLibrary", () => {
  it("discovers depth-1 and depth-2 skills with frontmatter names", () => {
    const { root, dir } = makeRoot("a");
    writeSkillMd(dir, "repo-one", "name: repo-one\ndescription: First\n");
    writeSkillMd(dir, "collection/sub-skill", "name: sub-skill\n");
    writeSkillMd(dir, "collection/plain", "");

    const result = discoverSkillLibrary([root], []);
    expect(result.roots).toEqual([
      { rootId: root.id, path: dir, status: "ok", entryCount: 3 },
    ]);
    const paths = result.entries.map((entry) => entry.libraryPath);
    expect(paths).toEqual([
      "collection/plain",
      "collection/sub-skill",
      "repo-one",
    ]);

    const byPath = new Map(result.entries.map((entry) => [entry.libraryPath, entry]));
    expect(byPath.get("repo-one")).toMatchObject({
      rootId: root.id,
      repoPath: "repo-one",
      repoName: "repo-one",
      name: "repo-one",
      nameSource: "frontmatter",
      description: "First",
      repoKind: "plain",
    });
    expect(byPath.get("collection/sub-skill")).toMatchObject({
      repoPath: "collection",
      repoName: "collection",
      name: "sub-skill",
      nameSource: "frontmatter",
    });
    expect(byPath.get("collection/plain")).toMatchObject({
      name: "plain",
      nameSource: "directory",
    });
  });

  it("does not auto-include depth-3 skills unless picked", () => {
    const { root, dir } = makeRoot("b");
    writeSkillMd(dir, "deep/a/b", "name: deep-skill\n");
    const picks: SkillLibraryPick[] = [
      { rootId: root.id, repoPath: "deep", skillPath: "deep/a/b" },
    ];

    const unpicked = discoverSkillLibrary([root], []);
    expect(unpicked.entries).toEqual([]);

    const picked = discoverSkillLibrary([root], picks);
    expect(picked.entries.map((entry) => entry.libraryPath)).toEqual([
      "deep/a/b",
    ]);
    expect(picked.entries[0]).toMatchObject({
      repoPath: "deep",
      repoName: "deep",
      name: "deep-skill",
    });
  });

  it("skips hidden and ignored directories at both levels", () => {
    const { root, dir } = makeRoot("c");
    writeSkillMd(dir, ".hidden-repo", "name: hidden\n");
    writeSkillMd(dir, "repo/node_modules/nested", "name: nm\n");
    writeSkillMd(dir, "repo/__pycache__/cache", "name: cache\n");
    writeSkillMd(dir, "visible", "name: visible\n");

    const result = discoverSkillLibrary([root], []);
    expect(result.entries.map((entry) => entry.libraryPath)).toEqual([
      "visible",
    ]);
  });

  it("lists root-level symlinks as unrecognized and never follows them", () => {
    const { root, dir } = makeRoot("d");
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "skill-disc-out-"));
    cleanups.push(() => fs.rmSync(outside, { recursive: true, force: true }));
    writeSkillMd(outside, "inside-link", "name: inside\n");
    fs.symlinkSync(path.join(outside, "inside-link"), path.join(dir, "linked"));
    writeSkillMd(dir, "real", "name: real\n");

    const result = discoverSkillLibrary([root], []);
    expect(result.entries.map((entry) => entry.libraryPath)).toEqual(["real"]);
    expect(result.unrecognized).toEqual([
      {
        rootId: root.id,
        libraryPath: "linked",
        reason: "symbolic-link",
      },
    ]);
  });

  it("skips symlinked subdirectories inside a repo", () => {
    const { root, dir } = makeRoot("e");
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "skill-disc-out2-"));
    cleanups.push(() => fs.rmSync(outside, { recursive: true, force: true }));
    writeSkillMd(outside, "target", "name: target\n");
    writeSkillMd(dir, "repo/real-skill", "name: real-skill\n");
    fs.symlinkSync(
      path.join(outside, "target"),
      path.join(dir, "repo", "linked"),
    );

    const result = discoverSkillLibrary([root], []);
    expect(result.entries.map((entry) => entry.libraryPath)).toEqual([
      "repo/real-skill",
    ]);
    expect(result.unrecognized).toEqual([]);
  });

  it("reports unparseable frontmatter without failing the scan", () => {
    const { root, dir } = makeRoot("f");
    writeSkillMd(dir, "broken", ": : :\n\t- [");
    writeSkillMd(dir, "healthy", "name: healthy\n");

    const result = discoverSkillLibrary([root], []);
    expect(result.entries.map((entry) => entry.libraryPath)).toEqual([
      "healthy",
    ]);
    expect(result.unparsable).toHaveLength(1);
    expect(result.unparsable[0]).toMatchObject({
      rootId: root.id,
      libraryPath: "broken",
    });
  });

  it("reads git origin url and branch from the repository unit", () => {
    const { root, dir } = makeRoot("g");
    const repoDir = path.join(dir, "git-repo");
    writeSkillMd(dir, path.join("git-repo"), "name: git-skill\n");
    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, ".git", "config"),
      '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://github.com/owner/repo.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n',
    );
    fs.writeFileSync(
      path.join(repoDir, ".git", "HEAD"),
      "ref: refs/heads/main\n",
    );

    const result = discoverSkillLibrary([root], []);
    expect(result.entries[0]).toMatchObject({
      repoKind: "git",
      sourceUrl: "https://github.com/owner/repo.git",
      sourceBranch: "main",
    });
  });

  it("marks an unavailable root without affecting other roots", () => {
    const good = makeRoot("h");
    const badDir = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "skill-disc-gone-")),
      "removed",
    );
    cleanups.push(() => {
      fs.rmSync(path.dirname(badDir), { recursive: true, force: true });
    });
    const bad: SkillLibraryRoot = {
      id: "lib_bad",
      path: badDir,
      addedAt: "2026-11-30",
    };
    writeSkillMd(good.dir, "survivor", "name: survivor\n");

    const result = discoverSkillLibrary([bad, good.root], []);
    expect(result.roots).toEqual([
      { rootId: bad.id, path: badDir, status: "unavailable", entryCount: 0 },
      {
        rootId: good.root.id,
        path: good.dir,
        status: "ok",
        entryCount: 1,
      },
    ]);
    expect(result.entries.map((entry) => entry.libraryPath)).toEqual([
      "survivor",
    ]);
  });

  it("does not write anything under the scanned roots", () => {
    const { root, dir } = makeRoot("i");
    writeSkillMd(dir, "watched", "name: watched\n");
    const before = snapshotTree(dir);

    discoverSkillLibrary([root], []);

    const after = snapshotTree(dir);
    expect(after.names).toEqual(before.names);
    expect(after.files).toEqual(before.files);
  });

  it("discovers 1000 repository units within 2 seconds", () => {
    const { root, dir } = makeRoot("perf");
    const frontmatter = "name: bulk\ndescription: bulk skill\n";
    for (let index = 0; index < 1000; index += 1) {
      const repo = path.join(dir, `bulk-${String(index).padStart(4, "0")}`);
      fs.mkdirSync(repo, { recursive: true });
      fs.writeFileSync(path.join(repo, "SKILL.md"), `---\n${frontmatter}---\n`);
      fs.writeFileSync(path.join(repo, "notes.md"), "notes\n");
    }

    const started = process.hrtime.bigint();
    const result = discoverSkillLibrary([root], []);
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;

    expect(result.entries).toHaveLength(1000);
    expect(elapsedMs).toBeLessThan(2000);
  });
});
