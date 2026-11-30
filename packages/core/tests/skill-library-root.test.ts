import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  skillLibraryRelativePath,
  resolveSkillLibraryPath,
  validateSkillLibraryRoot,
  type SkillLibraryRootValidationContext,
} from "../src/skill-library/skill-library-root";
import { afterEach, describe, expect, it } from "vitest";

function makeTmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeContext(overrides?: Partial<SkillLibraryRootValidationContext>) {
  const root = makeTmpDir("skill-lib-ctx-");
  const context = {
    dataRoot: path.join(root, "home", "data-root"),
    platformSkillDirs: [path.join(root, "platforms", "claude-skills")],
    platformNames: new Map([
      [path.join(root, "platforms", "claude-skills"), "claude"],
    ]),
    ...overrides,
  };
  return {
    context,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

describe("validateSkillLibraryRoot", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  function makeCandidate(): string {
    const dir = makeTmpDir("skill-lib-root-");
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  }

  it("accepts an existing writable directory", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const candidate = makeCandidate();
    const result = validateSkillLibraryRoot(candidate, [], context);
    expect(result.valid).toBe(true);
  });

  it("accepts a non-empty directory with existing content", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const candidate = makeCandidate();
    fs.writeFileSync(path.join(candidate, "existing.txt"), "hi");
    expect(validateSkillLibraryRoot(candidate, [], context).valid).toBe(true);
  });

  it.each([
    ["relative/path"],
    ["./relative"],
    ["../parent"],
    ["a/../b"],
  ])("rejects the relative path %s", (candidate) => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const result = validateSkillLibraryRoot(candidate, [], context);
    expect(result).toMatchObject({ valid: false, errorCode: "relative-path" });
  });

  it("rejects a path containing a null byte", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const result = validateSkillLibraryRoot(
      `${os.tmpdir()}/skills\0hidden`,
      [],
      context,
    );
    expect(result).toMatchObject({ valid: false, errorCode: "null-byte" });
  });

  it("rejects a non-existent path", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const result = validateSkillLibraryRoot(
      path.join(os.tmpdir(), `skill-lib-missing-${Date.now()}`),
      [],
      context,
    );
    expect(result).toMatchObject({ valid: false, errorCode: "missing" });
  });

  it("rejects a path that is a file, not a directory", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const file = path.join(makeTmpDir("skill-lib-file-"), "file.txt");
    fs.writeFileSync(file, "x");
    cleanups.push(() =>
      fs.rmSync(path.dirname(file), { recursive: true, force: true }),
    );
    expect(validateSkillLibraryRoot(file, [], context)).toMatchObject({
      valid: false,
      errorCode: "not-directory",
    });
  });

  it("rejects a read-only directory", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const dir = makeCandidate();
    fs.chmodSync(dir, 0o555);
    try {
      expect(validateSkillLibraryRoot(dir, [], context)).toMatchObject({
        valid: false,
        errorCode: "not-writable",
      });
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });

  it("rejects a directory inside the AgentsHub data root", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const nested = path.join(context.dataRoot, "my-skills");
    fs.mkdirSync(nested, { recursive: true });
    expect(validateSkillLibraryRoot(nested, [], context)).toMatchObject({
      valid: false,
      errorCode: "inside-data-root",
    });
    expect(validateSkillLibraryRoot(context.dataRoot, [], context)).toMatchObject(
      { valid: false, errorCode: "inside-data-root" },
    );
  });

  it("rejects a directory equal to or overlapping a platform skills directory", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const platformDir = context.platformSkillDirs[0]!;
    fs.mkdirSync(platformDir, { recursive: true });

    expect(validateSkillLibraryRoot(platformDir, [], context)).toMatchObject({
      valid: false,
      errorCode: "platform-conflict",
    });
    // Parent of the platform dir would contain it.
    const parent = path.dirname(platformDir);
    expect(validateSkillLibraryRoot(parent, [], context)).toMatchObject({
      valid: false,
      errorCode: "platform-conflict",
    });
    // Child of the platform dir would live inside a tool's own directory.
    const child = path.join(platformDir, "sub-library");
    fs.mkdirSync(child, { recursive: true });
    expect(validateSkillLibraryRoot(child, [], context)).toMatchObject({
      valid: false,
      errorCode: "platform-conflict",
    });
  });

  it("rejects a directory equal to or overlapping an existing library root", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const base = makeTmpDir("skill-lib-tree-");
    cleanups.push(() =>
      fs.rmSync(base, { recursive: true, force: true }),
    );
    const existing = path.join(base, "existing");
    fs.mkdirSync(existing, { recursive: true });
    const added: Array<{ id: string; path: string }> = [
      { id: "lib_1", path: existing },
    ];
    const same = validateSkillLibraryRoot(existing, added, context);
    expect(same).toMatchObject({ valid: false, errorCode: "library-conflict" });

    const child = path.join(existing, "nested");
    fs.mkdirSync(child, { recursive: true });
    expect(validateSkillLibraryRoot(child, added, context)).toMatchObject({
      valid: false,
      errorCode: "library-conflict",
    });

    // A dedicated ancestor subtree contains the existing root without
    // touching the data root, isolating the library-conflict rule.
    expect(validateSkillLibraryRoot(base, added, context)).toMatchObject({
      valid: false,
      errorCode: "library-conflict",
    });
  });

  it("does not mutate the existing roots list when rejecting", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const existing = makeCandidate();
    const added = [{ id: "lib_1", path: existing }];
    const snapshot = JSON.stringify(added);
    validateSkillLibraryRoot(existing, added, context);
    expect(JSON.stringify(added)).toBe(snapshot);
  });

  it("compares paths case-insensitively on darwin", () => {
    const { context, cleanup } = makeContext();
    cleanups.push(cleanup);
    const existing = makeCandidate();
    const added = [{ id: "lib_1", path: existing }];
    const upper = existing.replace(/([a-z])([A-Za-z]+)/, (_m, a, b) => {
      return a + b.toUpperCase();
    });
    if (upper === existing) {
      expect(validateSkillLibraryRoot(existing, added, context).valid).toBe(
        false,
      );
      return;
    }
    expect(validateSkillLibraryRoot(upper, added, context)).toMatchObject({
      valid: false,
      errorCode: "library-conflict",
    });
  });
});

describe("resolveSkillLibraryPath", () => {
  let root: string;
  afterEach(() => {
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  it("resolves a simple relative path", () => {
    root = makeTmpDir("skill-lib-res-");
    fs.mkdirSync(path.join(root, "repo-one", "sub"), { recursive: true });
    fs.writeFileSync(path.join(root, "repo-one", "SKILL.md"), "x");
    expect(resolveSkillLibraryPath(root, "repo-one/SKILL.md")).toBe(
      path.join(root, "repo-one", "SKILL.md"),
    );
    fs.mkdirSync(path.join(root, "repo-two", "sub", "skill"), {
      recursive: true,
    });
    expect(resolveSkillLibraryPath(root, "repo-two/sub/skill")).toBe(
      path.join(root, "repo-two", "sub", "skill"),
    );
  });

  it("rejects redundant dot segments so only canonical stored paths resolve", () => {
    root = makeTmpDir("skill-lib-res-");
    fs.mkdirSync(path.join(root, "repo-one", "sub"), { recursive: true });
    try {
      resolveSkillLibraryPath(root, "repo-one/./sub");
      expect.unreachable("dot segments must be rejected");
    } catch (error) {
      expect((error as { code?: string }).code).toBe("traversal");
    }
  });

  it("reports a missing path with the missing code", () => {
    root = makeTmpDir("skill-lib-res-");
    try {
      resolveSkillLibraryPath(root, "not-there");
      expect.unreachable("missing paths must throw");
    } catch (error) {
      expect((error as { code?: string }).code).toBe("missing");
    }
  });

  it.each([
    "../escape",
    "repo/../../escape",
    "/absolute/path",
    "repo\0null",
    "",
  ])("rejects the unsafe path %s", (relativePath) => {
    root = makeTmpDir("skill-lib-res-");
    expect(() => resolveSkillLibraryPath(root, relativePath)).toThrow();
  });

  it("rejects a final segment that is a symbolic link", () => {
    root = makeTmpDir("skill-lib-res-");
    const outside = makeTmpDir("skill-lib-outside-");
    const link = path.join(root, "dangling");
    fs.symlinkSync(path.join(outside, "target"), link);
    try {
      expect(() => resolveSkillLibraryPath(root, "dangling")).toThrow();
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("rejects a nested final segment that is a symbolic link", () => {
    root = makeTmpDir("skill-lib-res-");
    const outside = makeTmpDir("skill-lib-outside-");
    fs.mkdirSync(path.join(root, "repo"));
    fs.symlinkSync(outside, path.join(root, "repo", "link"));
    try {
      expect(() => resolveSkillLibraryPath(root, "repo/link")).toThrow();
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("skillLibraryRelativePath", () => {
  it("returns a /-separated relative path", () => {
    const root = makeTmpDir("skill-lib-rel-");
    try {
      expect(
        skillLibraryRelativePath(root, path.join(root, "repo", "skill")),
      ).toBe("repo/skill");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("returns an empty string for the root itself", () => {
    const root = makeTmpDir("skill-lib-rel-");
    try {
      expect(skillLibraryRelativePath(root, root)).toBe("");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("throws for a path outside the root", () => {
    const root = makeTmpDir("skill-lib-rel-");
    const outside = makeTmpDir("skill-lib-rel-out-");
    try {
      expect(() =>
        skillLibraryRelativePath(root, path.join(outside, "x")),
      ).toThrow();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
