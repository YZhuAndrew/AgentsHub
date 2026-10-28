/**
 * @vitest-environment node
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  computeDeployDirectoryFingerprint,
  inspectDeployTarget,
  parseInstallOverwriteOptions,
} from "../../../src/main/services/skill-deploy-target-guard";

const roots: string[] = [];

function createFixture(): {
  root: string;
  canonicalDir: string;
  targetDir: string;
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-deploy-guard-"));
  roots.push(root);
  const canonicalDir = path.join(root, "canonical", "demo-skill");
  const targetDir = path.join(root, "platform", "skills", "demo-skill");
  fs.mkdirSync(canonicalDir, { recursive: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  return { root, canonicalDir, targetDir };
}

function writeSkillTree(dir: string, marker: string, nested = true): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), `# Demo ${marker}\n`);
  if (nested) {
    fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "scripts", "run.sh"),
      `echo ${marker}\n`,
    );
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("inspectDeployTarget", () => {
  it("classifies a missing target as absent", async () => {
    const { canonicalDir, targetDir } = createFixture();
    const inspection = await inspectDeployTarget({
      targetDir,
      canonicalDir,
    });
    expect(inspection.state).toBe("absent");
    expect(inspection.targetFingerprint).toBeUndefined();
    expect(inspection.canonicalFingerprint).toBeUndefined();
  });

  it("classifies a broken symlink as absent because nothing user-owned is behind it", async () => {
    const { canonicalDir, targetDir } = createFixture();
    fs.symlinkSync(path.join(os.tmpdir(), "guard-missing-target"), targetDir, "dir");
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("absent");
  });

  it("classifies a symlink resolving to the canonical dir as ours-symlink without hashing", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    fs.symlinkSync(canonicalDir, targetDir, "dir");
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("ours-symlink");
    expect(inspection.targetFingerprint).toBeUndefined();
    expect(inspection.canonicalFingerprint).toBeUndefined();
  });

  it("classifies a symlink pointing elsewhere as modified-copy", async () => {
    const { root, canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    const foreignDir = path.join(root, "foreign", "demo-skill");
    writeSkillTree(foreignDir, "foreign");
    fs.symlinkSync(foreignDir, targetDir, "dir");
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("modified-copy");
  });

  it("classifies an identical copy as unmodified-copy with equal fingerprints", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    writeSkillTree(targetDir, "v1");
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("unmodified-copy");
    expect(inspection.targetFingerprint).toBe(inspection.canonicalFingerprint);
    expect(inspection.canonicalFingerprint).toBeTruthy();
  });

  it("classifies a copy matching the recorded deployed fingerprint as unmodified-copy even when canonical moved on", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(targetDir, "deployed-v1");
    const deployedFingerprint =
      await computeDeployDirectoryFingerprint(targetDir);
    writeSkillTree(canonicalDir, "v2");
    const inspection = await inspectDeployTarget({
      targetDir,
      canonicalDir,
      record: { deployedFingerprint },
    });
    expect(inspection.state).toBe("unmodified-copy");
    expect(inspection.targetFingerprint).toBe(deployedFingerprint);
  });

  it("classifies a changed copy with no record as modified-copy", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    writeSkillTree(targetDir, "user-edit");
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("modified-copy");
    expect(inspection.targetFingerprint).toBeTruthy();
    expect(inspection.targetFingerprint).not.toBe(
      inspection.canonicalFingerprint,
    );
  });

  it("classifies a changed copy with a non-matching record as modified-copy", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    writeSkillTree(targetDir, "user-edit");
    const inspection = await inspectDeployTarget({
      targetDir,
      canonicalDir,
      record: { deployedFingerprint: "stale-fingerprint" },
    });
    expect(inspection.state).toBe("modified-copy");
  });

  it("classifies a plain file at the target path as modified-copy", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    fs.writeFileSync(targetDir, "not a directory");
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("modified-copy");
  });

  it("classifies an empty target directory against a non-empty canonical as modified-copy", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    fs.mkdirSync(targetDir, { recursive: true });
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("modified-copy");
  });

  it("degrades to modified-copy when the target cannot be stat-ed", async () => {
    const { root, canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    const blocker = path.join(root, "blocker");
    fs.writeFileSync(blocker, "a file, not a directory");
    const unreachableTarget = path.join(blocker, "demo-skill");
    const inspection = await inspectDeployTarget({
      targetDir: unreachableTarget,
      canonicalDir,
    });
    expect(inspection.state).toBe("modified-copy");
    expect(inspection.targetPath).toBe(unreachableTarget);
  });

  it("degrades to modified-copy when the target fingerprint cannot be read", async () => {
    const { canonicalDir, targetDir } = createFixture();
    writeSkillTree(canonicalDir, "v1");
    writeSkillTree(targetDir, "v1");
    fs.chmodSync(path.join(targetDir, "SKILL.md"), 0o000);
    try {
      const inspection = await inspectDeployTarget({
        targetDir,
        canonicalDir,
      });
      expect(inspection.state).toBe("modified-copy");
    } finally {
      fs.chmodSync(path.join(targetDir, "SKILL.md"), 0o644);
    }
  });

  it("treats unicode and emoji filenames as fingerprint-stable across copies", async () => {
    const { canonicalDir, targetDir } = createFixture();
    const fileName = "报告-🎬.md";
    for (const dir of [canonicalDir, targetDir]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, fileName), "内容 🏳️‍🌈\n");
    }
    const inspection = await inspectDeployTarget({ targetDir, canonicalDir });
    expect(inspection.state).toBe("unmodified-copy");
  });
});

describe("parseInstallOverwriteOptions", () => {
  it("returns empty options for absent payloads", () => {
    expect(parseInstallOverwriteOptions(undefined)).toEqual({});
    expect(parseInstallOverwriteOptions(null)).toEqual({});
  });

  it("passes through an explicit overwrite confirmation", () => {
    expect(parseInstallOverwriteOptions({ overwriteDirtyTarget: true })).toEqual(
      { overwriteDirtyTarget: true },
    );
    expect(
      parseInstallOverwriteOptions({ overwriteDirtyTarget: false }),
    ).toEqual({ overwriteDirtyTarget: false });
  });

  it("rejects non-object payloads", () => {
    expect(() => parseInstallOverwriteOptions("force")).toThrow(
      "install options must be an object when provided",
    );
    expect(() => parseInstallOverwriteOptions([true])).toThrow(
      "install options must be an object when provided",
    );
  });

  it("rejects non-boolean overwrite flags", () => {
    expect(() =>
      parseInstallOverwriteOptions({ overwriteDirtyTarget: "yes" }),
    ).toThrow("overwriteDirtyTarget must be a boolean when provided");
  });
});
