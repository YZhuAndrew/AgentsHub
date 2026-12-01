import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { lstatSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platformDirHolder = vi.hoisted(() => ({ dir: "" }));

import {
  uninstallSkillMdForSkill,
} from "../../../src/main/services/skill-installer-platform";
import { installToSkillLibrary } from "@agentshub/core";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));
vi.mock("../../../src/main/services/skill-installer-internal", () => ({
  getSkillsDirAccessor: vi.fn(() => "/prompthub/skills"),
  initSkillsDir: vi.fn(async () => undefined),
  validateSkillName: vi.fn(),
  fileExists: vi.fn(async (target: string) => { try { require("node:fs").lstatSync(target); return true; } catch { return false; } }),
  getErrorCode: vi.fn((e: unknown) =>
    (e as { code?: string })?.code ?? undefined,
  ),
}));

vi.mock("../../../src/main/services/skill-installer-utils", () => ({
  getPlatformSkillsDir: vi.fn(() => platformDirHolder.dir),
  getCustomAgentPlatforms: vi.fn(() => []),
  getConfiguredBuiltinAgentPlatformIds: vi.fn(() => []),
  validateMCPConfig: vi.fn(),
}));

describe("conservative uninstall (library mode)", () => {
  let root: string;
  let libraryDir: string;
  let platformDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-uninstall-safety-"));
    libraryDir = path.join(root, "library");
    platformDir = path.join(root, "platform-skills");
    platformDirHolder.dir = platformDir;
    fs.mkdirSync(libraryDir, { recursive: true });
    fs.mkdirSync(platformDir, { recursive: true });
    fs.mkdirSync(path.join(libraryDir, "my-skill"), { recursive: true });
    fs.writeFileSync(path.join(libraryDir, "my-skill", "SKILL.md"), "# v\n");
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function seedPlatform(kind: "symlink" | "copy-modified"): void {
    const target = path.join(platformDir, "writer");
    if (kind === "symlink") {
      fs.symlinkSync(
        path.join(libraryDir, "my-skill"),
        target,
        "dir",
      );
    } else {
      fs.cpSync(path.join(libraryDir, "my-skill"), target, {
        recursive: true,
      });
      // Modify after "deploy" so the fingerprint check flags it.
      fs.writeFileSync(
        path.join(target, "user-notes.md"),
        "user edits\n",
      );
    }
  }

  it("uninstalling a symlinked skill keeps the library directory", async () => {
    seedPlatform("symlink");
    await uninstallSkillMdForSkill(
      { id: "s1", name: "writer", source_id: "src" },
      "claude",
      [],
      path.join(libraryDir, "my-skill"),
    );
    expect(fs.existsSync(path.join(platformDir, "writer"))).toBe(false);
    expect(
      fs.readFileSync(path.join(libraryDir, "my-skill", "SKILL.md"), "utf8"),
    ).toBe("# v\n");
  });

  it("refuses to delete a modified copy and keeps user files", async () => {
    seedPlatform("copy-modified");
    await expect(
      uninstallSkillMdForSkill(
        { id: "s1", name: "writer", source_id: "src" },
        "claude",
        [],
        path.join(libraryDir, "my-skill"),
      ),
    ).rejects.toThrow(/modified after install/i);
    expect(
      fs.readFileSync(path.join(platformDir, "writer", "user-notes.md"), "utf8"),
    ).toBe("user edits\n");
    expect(
      fs.existsSync(path.join(libraryDir, "my-skill", "SKILL.md")),
    ).toBe(true);
  });

  it("does not touch the library root during uninstall", async () => {
    seedPlatform("symlink");
    const before = fs.readdirSync(libraryDir).sort();
    await uninstallSkillMdForSkill(
      { id: "s1", name: "writer", source_id: "src" },
      "claude",
      [],
      path.join(libraryDir, "my-skill"),
    );
    expect(fs.readdirSync(libraryDir).sort()).toEqual(before);
    void installToSkillLibrary;
  });
});
