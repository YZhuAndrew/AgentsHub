/**
 * @vitest-environment node
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DatabaseAdapter, SCHEMA } from "@agentshub/db";
import type {
  RegistrySkill,
  SkillPackageOperationRequest,
} from "@agentshub/shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CanonicalSkillDB } from "@agentshub/core/canonical-skill-db";
import { readSkillResourceBundle } from "@agentshub/core/skill-resource-schema";
import {
  writeCanonicalStorageAuthority,
  writeRuntimeLayoutState,
} from "@agentshub/core";
import {
  configureRuntimePaths,
  getDataDir,
  getOperationsDir,
  resetRuntimePaths,
} from "../../../src/main/runtime-paths";
import { SkillPackageLifecycleService } from "../../../src/main/services/skill-package-lifecycle";
import {
  cleanupAbandonedSkillPackageOperations,
  createDesktopSkillPackageLifecycleDependencies,
} from "../../../src/main/services/skill-package-lifecycle-desktop";

const registrySkill: RegistrySkill = {
  slug: "canonical-writer",
  name: "Canonical Writer",
  description: "Write under canonical authority",
  category: "general",
  author: "AgentsHub",
  source_id: "source-canonical-writer",
  source_url: "https://example.com/canonical-writer/SKILL.md",
  tags: [],
  version: "1.0.0",
  content: "# Canonical Writer\n",
};

function installRequest(): SkillPackageOperationRequest {
  return {
    operation: "install",
    registrySkill,
    source: {
      kind: "content",
      sourceUrl: registrySkill.source_url,
      content: registrySkill.content,
    },
    content: registrySkill.content,
  };
}

function updateRequest(
  skillId: string,
  content: string,
): SkillPackageOperationRequest {
  return {
    operation: "update",
    skillId,
    registrySkill: { ...registrySkill, version: "1.1.0", content },
    source: {
      kind: "content",
      sourceUrl: registrySkill.source_url,
      content,
    },
    content,
  };
}

describe("canonical Skill package lifecycle", () => {
  let root: string;
  let database: DatabaseAdapter.Database;

  beforeEach(() => {
    root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-install-"),
    );
    configureRuntimePaths({ userDataPath: root });
    writeRuntimeLayoutState(root);
    writeCanonicalStorageAuthority(root, {
      consistencyId: "c".repeat(64),
      operationId: "canonical-package-lifecycle-test",
    });
    database = new DatabaseAdapter(path.join(root, "data", "prompthub.db"));
    database.exec(SCHEMA);
  });

  afterEach(() => {
    database.close();
    resetRuntimePaths();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("cleans interrupted canonical staging and its pending bundle on restart", async () => {
    const skillDb = new CanonicalSkillDB(database);
    const pending = skillDb.create({
      name: "interrupted-canonical-install",
      protocol_type: "skill",
      content: "# Interrupted\n",
      is_favorite: false,
      source_last_error: "PACKAGE_OPERATION_PENDING",
    });
    const operationRoot = path.join(
      getOperationsDir(),
      "skill-package-lifecycle",
      "op-interrupted",
    );
    fs.mkdirSync(operationRoot, { recursive: true });
    fs.writeFileSync(path.join(operationRoot, "staged.tmp"), "partial");

    await cleanupAbandonedSkillPackageOperations(skillDb, {
      recoverAll: true,
    });

    expect(skillDb.getById(pending.id)).toBeNull();
    expect(fs.existsSync(operationRoot)).toBe(false);
    expect(fs.existsSync(path.join(getDataDir(), "skills", pending.id))).toBe(
      false,
    );
  });
});
