/**
 * FR-001 (skill-canonical-import-container-collision): the legacy managed
 * Skill container root must leave the canonical bundle tree once
 * canonical-files authority is active. Field defect: variant containers
 * written to data/skills collided with canonical skill bundles and broke
 * every Git-package import with "resource bundle contains undeclared
 * directory: .prompthub".
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { writeCanonicalStorageAuthority } from "../src/canonical-storage-authority";
import {
  configureRuntimePaths,
  getCacheDir,
  getDataDir,
  getSkillsDir,
  refreshRuntimeStorageContext,
} from "../src/runtime-paths";

describe("getSkillsDir authority resolution", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skills-dir-authority-"));
    configureRuntimePaths({ userDataPath: root });
    refreshRuntimeStorageContext();
  });

  afterEach(() => {
    refreshRuntimeStorageContext();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("keeps the runtime skills path under database-catalog authority", () => {
    fs.mkdirSync(path.join(root, "data"), { recursive: true });
    refreshRuntimeStorageContext();

    expect(getSkillsDir()).toBe(path.join(getDataDir(), "skills"));
  });

  it("moves the managed container root to cache/skill-containers under canonical-files authority", () => {
    fs.mkdirSync(path.join(root, "data"), { recursive: true });
    writeCanonicalStorageAuthority(root, {
      consistencyId: "a".repeat(64),
      operationId: "op-test",
    });
    refreshRuntimeStorageContext();

    expect(getSkillsDir()).toBe(
      path.join(getCacheDir(), "skill-containers"),
    );
    // The canonical bundle root stays on the data tree, distinct from the
    // container root.
    expect(getSkillsDir()).not.toBe(path.join(getDataDir(), "skills"));
  });
});
