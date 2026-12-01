import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  classifySkillSymlink,
  copySkillDirectoryWithIgnore,
  createSkillPackageIgnoreMatcher,
} from "../src/skill-library/skill-package-ignore";

describe("skill-package-ignore", () => {
  let root: string;
  let sourceDir: string;
  let targetDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-ignore-"));
    sourceDir = path.join(root, "skill");
    targetDir = path.join(root, "copy");
    fs.mkdirSync(sourceDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("copies files while skipping ignored entries consistently", () => {
    fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# skill\n");
    fs.writeFileSync(path.join(sourceDir, ".env"), "SECRET=1\n");
    fs.writeFileSync(
      path.join(sourceDir, ".env.example"),
      "SECRET=\n",
    );
    fs.mkdirSync(path.join(sourceDir, "node_modules", "left-pad"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(sourceDir, "node_modules", "left-pad", "index.js"),
      "x\n",
    );
    fs.mkdirSync(path.join(sourceDir, "docs"), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, "docs", "guide.md"), "g\n");

    const shouldIgnore = createSkillPackageIgnoreMatcher("");
    const { copiedFiles, symlinkWarnings } = copySkillDirectoryWithIgnore(
      sourceDir,
      targetDir,
      shouldIgnore,
    );

    expect(fs.existsSync(path.join(targetDir, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(targetDir, ".env"))).toBe(false);
    expect(fs.existsSync(path.join(targetDir, ".env.example"))).toBe(true);
    expect(fs.existsSync(path.join(targetDir, "node_modules"))).toBe(false);
    expect(fs.existsSync(path.join(targetDir, "docs", "guide.md"))).toBe(true);
    expect(symlinkWarnings).toEqual([]);
    expect(copiedFiles).toBe(3); // SKILL.md, .env.example, docs/guide.md
  });

  it("classifies internal, escaping, and dangling symlinks", () => {
    fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# s\n");
    fs.writeFileSync(path.join(sourceDir, "inside.md"), "i\n");
    fs.writeFileSync(path.join(root, "outside.md"), "o\n");
    fs.symlinkSync(
      path.join(sourceDir, "inside.md"),
      path.join(sourceDir, "internal-link"),
    );
    fs.symlinkSync(
      path.join(root, "outside.md"),
      path.join(sourceDir, "escaping-link"),
    );
    fs.symlinkSync(
      path.join(sourceDir, "missing.md"),
      path.join(sourceDir, "dangling-link"),
    );

    expect(
      classifySkillSymlink(
        path.join(sourceDir, "internal-link"),
        sourceDir,
      ).disposition,
    ).toBe("internal");
    expect(
      classifySkillSymlink(
        path.join(sourceDir, "escaping-link"),
        sourceDir,
      ).disposition,
    ).toBe("escaping");
    expect(
      classifySkillSymlink(
        path.join(sourceDir, "dangling-link"),
        sourceDir,
      ).disposition,
    ).toBe("dangling");
  });

  it("copies internal symlinks and reports escaping/dangling ones", () => {
    fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# s\n");
    fs.writeFileSync(path.join(sourceDir, "inside.md"), "i\n");
    fs.mkdirSync(path.join(root, "outside"), { recursive: true });
    fs.writeFileSync(path.join(root, "outside", "secret.md"), "s\n");
    fs.symlinkSync(
      path.join(sourceDir, "inside.md"),
      path.join(sourceDir, "internal-link"),
    );
    fs.symlinkSync(
      path.join(root, "outside", "secret.md"),
      path.join(sourceDir, "escaping-link"),
    );
    fs.symlinkSync(
      path.join(sourceDir, "missing.md"),
      path.join(sourceDir, "dangling-link"),
    );

    const shouldIgnore = createSkillPackageIgnoreMatcher("");
    const { symlinkWarnings } = copySkillDirectoryWithIgnore(
      sourceDir,
      targetDir,
      shouldIgnore,
    );

    // Internal link resolves into the copy and is materialized.
    expect(fs.existsSync(path.join(targetDir, "internal-link"))).toBe(true);
    // Escaping link content must NOT leak into the copy.
    expect(fs.existsSync(path.join(targetDir, "escaping-link"))).toBe(false);
    expect(fs.existsSync(path.join(targetDir, "dangling-link"))).toBe(false);
    expect(
      symlinkWarnings.map((warning) => warning.disposition).sort(),
    ).toEqual(["dangling", "escaping"]);
  });

  it("honors .prompthubignore additions on top of built-in rules", () => {
    fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "# s\n");
    fs.writeFileSync(path.join(sourceDir, "draft.md"), "d\n");
    fs.writeFileSync(
      path.join(sourceDir, ".prompthubignore"),
      "draft.md\n",
    );

    const shouldIgnore = createSkillPackageIgnoreMatcher("draft.md\n");
    copySkillDirectoryWithIgnore(sourceDir, targetDir, shouldIgnore);
    expect(fs.existsSync(path.join(targetDir, "draft.md"))).toBe(false);
  });
});
