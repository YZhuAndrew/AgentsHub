/**
 * @vitest-environment node
 *
 * Pipeline-level tests for the deploy dirty-target guard: real filesystem
 * behavior with only the path-resolution seams mocked, so fingerprint
 * comparison, activation bookkeeping, and overwrite behavior are asserted
 * as durable side effects.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PLATFORM_ACTIVATION_STATE_FILE } from "../../../src/main/services/skill-installer-platform";

const roots: string[] = [];

const utilsMocks = vi.hoisted(() => ({
  getPlatformSkillsDir: vi.fn(),
  getCustomAgentPlatforms: vi.fn(() => []),
  getConfiguredBuiltinAgentPlatformIds: vi.fn(() => []),
  validateMCPConfig: vi.fn(),
}));

const repoMocks = vi.hoisted(() => ({
  saveContentToLocalRepo: vi.fn(),
}));

const cherryStudioMocks = vi.hoisted(() => ({
  isCherryStudioPlatform: vi.fn(() => false),
  getCherryStudioSkillStatus: vi.fn(() => false),
  installCherryStudioSkill: vi.fn(),
  uninstallCherryStudioSkill: vi.fn(),
}));

vi.mock("../../../src/main/services/skill-installer-utils", () => ({
  getPlatformSkillsDir: utilsMocks.getPlatformSkillsDir,
  getCustomAgentPlatforms: utilsMocks.getCustomAgentPlatforms,
  getConfiguredBuiltinAgentPlatformIds:
    utilsMocks.getConfiguredBuiltinAgentPlatformIds,
  validateMCPConfig: utilsMocks.validateMCPConfig,
}));

vi.mock("../../../src/main/services/skill-installer-repo", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveContentToLocalRepo: repoMocks.saveContentToLocalRepo,
}));

vi.mock("../../../src/main/services/cherry-studio-skill-platform", () => ({
  isCherryStudioPlatform: cherryStudioMocks.isCherryStudioPlatform,
  getCherryStudioSkillStatus: cherryStudioMocks.getCherryStudioSkillStatus,
  installCherryStudioSkill: cherryStudioMocks.installCherryStudioSkill,
  uninstallCherryStudioSkill: cherryStudioMocks.uninstallCherryStudioSkill,
}));

import {
  installSkillMdForSkill,
  installSkillMdSymlinkForSkill,
} from "../../../src/main/services/skill-installer-platform";
import { computeDeployDirectoryFingerprint } from "../../../src/main/services/skill-deploy-target-guard";

const skill = {
  id: "skill-1",
  name: "demo-skill",
  source_id: null,
  source_url: null,
  local_repo_path: null,
};

let platformSkillsDir = "";
let canonicalDir = "";

function createFixture(): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-deploy-pipeline-"));
  roots.push(root);
  platformSkillsDir = path.join(root, "agent", "skills");
  canonicalDir = path.join(root, "canonical", "demo-skill");
  utilsMocks.getPlatformSkillsDir.mockReturnValue(platformSkillsDir);
  repoMocks.saveContentToLocalRepo.mockResolvedValue(canonicalDir);
}

function writeSkillTree(dir: string, marker: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), `# Demo ${marker}\n`);
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "run.sh"), `echo ${marker}\n`);
}

function readActivationRecord(): Record<string, unknown> | undefined {
  const statePath = path.join(platformSkillsDir, PLATFORM_ACTIVATION_STATE_FILE);
  if (!fs.existsSync(statePath)) return undefined;
  const parsed = JSON.parse(fs.readFileSync(statePath, "utf-8")) as Record<
    string,
    Record<string, unknown>
  >;
  return parsed[skill.name];
}

beforeEach(() => {
  createFixture();
});

afterEach(() => {
  vi.clearAllMocks();
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("skill deploy dirty target pipeline", () => {
  it("blocks a copy deploy over an externally modified target and leaves it untouched", async () => {
    writeSkillTree(canonicalDir, "v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "user-edit");

    const result = await installSkillMdForSkill(
      skill,
      "# Demo v1\n",
      "codex",
      canonicalDir,
      [skill.name],
    );

    expect(result.dirtyTarget).toBeDefined();
    expect(result.dirtyTarget?.targetPath).toBe(targetDir);
    expect(result.dirtyTarget?.canonicalFingerprint).not.toBe(
      result.dirtyTarget?.targetFingerprint,
    );
    expect(fs.readFileSync(path.join(targetDir, "SKILL.md"), "utf-8")).toBe(
      "# Demo user-edit\n",
    );
  });

  it("overwrites a modified copy when force is requested and records the deployed fingerprint", async () => {
    writeSkillTree(canonicalDir, "v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "user-edit");

    const result = await installSkillMdForSkill(
      skill,
      "# Demo v1\n",
      "codex",
      canonicalDir,
      [skill.name],
      { overwriteDirtyTarget: true },
    );

    expect(result.dirtyTarget).toBeUndefined();
    expect(result.effectiveMode).toBe("copy");
    expect(fs.readFileSync(path.join(targetDir, "SKILL.md"), "utf-8")).toBe(
      "# Demo v1\n",
    );
    const canonicalFingerprint =
      await computeDeployDirectoryFingerprint(canonicalDir);
    expect(readActivationRecord()?.deployedFingerprint).toBe(
      canonicalFingerprint,
    );
  });

  it("silently replaces an unmodified copy via the copy pipeline and records the fingerprint", async () => {
    writeSkillTree(canonicalDir, "v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "v1");

    const result = await installSkillMdForSkill(
      skill,
      "# Demo v1\n",
      "codex",
      canonicalDir,
      [skill.name],
    );

    expect(result.dirtyTarget).toBeUndefined();
    const canonicalFingerprint =
      await computeDeployDirectoryFingerprint(canonicalDir);
    expect(readActivationRecord()?.deployedFingerprint).toBe(
      canonicalFingerprint,
    );
  });

  it("lets a normal update through silently when the target matches the recorded deployed fingerprint", async () => {
    writeSkillTree(canonicalDir, "deployed-v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "deployed-v1");
    // First deploy records the fingerprint of what landed on disk.
    await installSkillMdForSkill(skill, "# Demo deployed-v1\n", "codex", canonicalDir, [skill.name]);

    // Canonical moves on (a skill update); the on-disk copy is untouched.
    writeSkillTree(canonicalDir, "v2");

    const result = await installSkillMdForSkill(
      skill,
      "# Demo v2\n",
      "codex",
      canonicalDir,
      [skill.name],
    );

    expect(result.dirtyTarget).toBeUndefined();
    expect(fs.readFileSync(path.join(targetDir, "SKILL.md"), "utf-8")).toBe(
      "# Demo v2\n",
    );
  });

  it("blocks a symlink deploy over an externally modified target without removing it", async () => {
    writeSkillTree(canonicalDir, "v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "user-edit");

    const result = await installSkillMdSymlinkForSkill(
      skill,
      "# Demo v1\n",
      "codex",
      canonicalDir,
      [skill.name],
    );

    expect(result.dirtyTarget).toBeDefined();
    const stat = fs.lstatSync(targetDir);
    expect(stat.isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(targetDir, "SKILL.md"), "utf-8")).toBe(
      "# Demo user-edit\n",
    );
  });

  it("force-overwrites a modified target with a symlink when requested", async () => {
    writeSkillTree(canonicalDir, "v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "user-edit");

    const result = await installSkillMdSymlinkForSkill(
      skill,
      "# Demo v1\n",
      "codex",
      canonicalDir,
      [skill.name],
      { overwriteDirtyTarget: true },
    );

    expect(result.dirtyTarget).toBeUndefined();
    expect(result.effectiveMode).toBe("symlink");
    expect(fs.lstatSync(targetDir).isSymbolicLink()).toBe(true);
    const canonicalFingerprint =
      await computeDeployDirectoryFingerprint(canonicalDir);
    expect(readActivationRecord()?.deployedFingerprint).toBe(
      canonicalFingerprint,
    );
  });

  it("installs a symlink over an identical copy without prompting and records the fingerprint", async () => {
    writeSkillTree(canonicalDir, "v1");
    const targetDir = path.join(platformSkillsDir, skill.name);
    writeSkillTree(targetDir, "v1");

    const result = await installSkillMdSymlinkForSkill(
      skill,
      "# Demo v1\n",
      "codex",
      canonicalDir,
      [skill.name],
    );

    expect(result.dirtyTarget).toBeUndefined();
    expect(fs.lstatSync(targetDir).isSymbolicLink()).toBe(true);
    expect(readActivationRecord()?.deployedFingerprint).toBeTruthy();
  });
});
