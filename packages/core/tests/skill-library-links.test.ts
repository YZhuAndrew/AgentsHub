import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  linkRepoToTargetAtomic,
  isLegacyManagedLinkTarget,
} from "../src/skill-library/skill-library-links";

describe("linkRepoToTargetAtomic", () => {
  let root: string;
  let sourceDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-links-"));
    sourceDir = path.join(root, "library", "my-skill");
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# v1\n");
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("creates a directory symlink when the target is absent", async () => {
    const target = path.join(root, "platform-skills", "my-skill");
    fs.mkdirSync(path.dirname(target), { recursive: true });

    await linkRepoToTargetAtomic(sourceDir, target);

    expect(fs.lstatSync(target).isSymbolicLink()).toBe(true);
    expect(fs.readlinkSync(target)).toBe(sourceDir);
    expect(fs.readFileSync(path.join(target, "SKILL.md"), "utf8")).toBe(
      "# v1\n",
    );
  });

  it("atomically replaces an existing link to the same skill", async () => {
    const target = path.join(root, "platform-skills", "my-skill");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.symlinkSync(sourceDir, target, "dir");

    fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# v2\n");
    const movedSource = path.join(root, "library", "moved");
    fs.renameSync(sourceDir, movedSource);

    await linkRepoToTargetAtomic(movedSource, target);

    expect(fs.readlinkSync(target)).toBe(movedSource);
    expect(
      fs.readFileSync(path.join(target, "SKILL.md"), "utf8"),
    ).toBe("# v2\n");
    // The swap never leaves the target missing at rest.
    expect(fs.existsSync(target)).toBe(true);
  });

  it("refuses to replace a real directory without explicit consent", async () => {
    const target = path.join(root, "platform-skills", "my-skill");
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, "user-file.txt"), "keep\n");

    await expect(
      linkRepoToTargetAtomic(sourceDir, target),
    ).rejects.toThrow(/real directory/i);

    // The user directory is untouched.
    expect(fs.readFileSync(path.join(target, "user-file.txt"), "utf8")).toBe(
      "keep\n",
    );
    expect(fs.lstatSync(target).isSymbolicLink()).toBe(false);
  });

  it("replaces a real directory only with explicit consent", async () => {
    const target = path.join(root, "platform-skills", "my-skill");
    fs.mkdirSync(target, { recursive: true });

    await linkRepoToTargetAtomic(sourceDir, target, {
      replaceRealDirectory: true,
    });
    expect(fs.lstatSync(target).isSymbolicLink()).toBe(true);
  });

  it("keeps the previous target when staging fails", async () => {
    const target = path.join(root, "platform-skills", "my-skill");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.symlinkSync(sourceDir, target, "dir");

    // A staging entry with the same name makes rename fail mid-flight.
    const stagingProbe = `${target}.staging-probe`;
    fs.mkdirSync(stagingProbe);

    await expect(
      linkRepoToTargetAtomic(sourceDir, target, {
        stagingDirFactory: (base) => `${base}.staging-probe`,
      }),
    ).rejects.toBeTruthy();

    expect(fs.readlinkSync(target)).toBe(sourceDir);
    fs.rmSync(stagingProbe, { recursive: true, force: true });
  });
});

describe("isLegacyManagedLinkTarget", () => {
  const userDataRoot = path.join(os.homedir(), "Library/Application Support/PromptHub");

  it.each([
    [
      "canonical bundle path",
      path.join(userDataRoot, "data/skills/69f8ccb0-f533-450e-84f8-d4e3443acaeb/files"),
    ],
    [
      "cache workspace path",
      path.join(userDataRoot, "cache/skill-workspaces/69f8ccb0-f533-450e-84f8-d4e3443acaeb"),
    ],
    [
      "legacy managed container path",
      path.join(userDataRoot, "skills/some-variant/repo"),
    ],
  ])("recognizes the %s", (_label, target) => {
    expect(isLegacyManagedLinkTarget(target, userDataRoot)).toBe(true);
  });

  it.each([
    ["a user library directory", path.join(os.homedir(), "git-projects/skills/aihot")],
    ["an unrelated tool directory", path.join(os.homedir(), ".codex/skills/x")],
    ["a path that only shares a prefix", `${userDataRoot}-backup/data/skills/x`],
  ])("rejects %s", (_label, target) => {
    expect(isLegacyManagedLinkTarget(target, userDataRoot)).toBe(false);
  });
});
