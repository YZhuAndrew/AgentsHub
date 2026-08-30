/**
 * @vitest-environment node
 *
 * FR-SRC-003 (skill-source-identity-contract): a package update driven by a
 * synthesized installed-source candidate must not persist the candidate's
 * ephemeral repo-level identity. Before the fix, `deriveSourceId` trusted
 * `request.registrySkill.source_id`, the update wrote the repo-level hash
 * into the unique column, and any sibling row already holding that hash
 * (legacy poison) failed the update with "Skill source already exists".
 *
 * Field defect (2026-08-30, dbs-action): every sibling of a multi-skill
 * repository was permanently un-updatable once one sibling claimed the
 * shared identity.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gitCloneMock = vi.hoisted(() => vi.fn());

vi.mock("../../../src/main/services/skill-installer-utils", async (
  importOriginal,
) => {
  const actual =
    await importOriginal<
      typeof import("../../../src/main/services/skill-installer-utils")
    >();
  return {
    ...actual,
    gitClone: gitCloneMock,
  };
});

import { writeCanonicalStorageAuthority } from "@agentshub/core";
import { closeDatabase, initDatabase } from "@agentshub/db";
import { CanonicalSkillDB } from "@agentshub/core";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";
import type {
  RegistrySkill,
  SkillPackageOperationRequest,
} from "@agentshub/shared/types";
import { configureRuntimePaths, refreshRuntimeStorageContext } from "../../../src/main/runtime-paths";
import {
  createDesktopSkillPackageLifecycleDependencies,
} from "../../../src/main/services/skill-package-lifecycle-desktop";
import { SkillPackageLifecycleService } from "../../../src/main/services/skill-package-lifecycle";

const REPO_URL = "https://github.com/dontbesilent2025/dbskill";
const BRANCH = "main";
const EPHEMERAL_REPO_LEVEL_ID = buildSkillSourceId({
  sourceType: "installed-source",
  sourceUrl: REPO_URL,
});
const DERIVED_PER_SKILL_ID = buildSkillSourceId({
  sourceType: "remote-git",
  sourceUrl: REPO_URL,
  branch: BRANCH,
  skillPath: "dbs-action",
});

function skillContent(version: string): string {
  return `---\nname: dbs-action\ndescription: dbs action skill\nversion: ${version}\n---\n\n# DBS Action\n`;
}

const candidateSkill: RegistrySkill = {
  slug: "dbs-action",
  name: "dbs-action",
  install_name: "dbs-action",
  description: "dbs action skill",
  category: "general",
  author: "dontbesilent2025",
  source_url: REPO_URL,
  source_branch: BRANCH,
  tags: [],
  version: "1.0.1",
  content: skillContent("1.0.1"),
  source_id: EPHEMERAL_REPO_LEVEL_ID,
  source_id_ephemeral: true,
};

describe("package update with an ephemeral installed-source identity", () => {
  let root: string;
  let fixtureRepo: string;
  let rawDb: ReturnType<typeof initDatabase>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-identity-"));
    fs.mkdirSync(path.join(root, "data"), { recursive: true });
    writeCanonicalStorageAuthority(root, {
      consistencyId: "b".repeat(64),
      operationId: "op-identity-test",
    });
    configureRuntimePaths({ userDataPath: root });
    refreshRuntimeStorageContext();

    fixtureRepo = path.join(root, "fixture-repo");
    fs.mkdirSync(fixtureRepo, { recursive: true });
    fs.writeFileSync(path.join(fixtureRepo, "SKILL.md"), skillContent("1.0.1"), "utf-8");

    gitCloneMock.mockReset().mockImplementation(
      async (
        _url: string,
        destDir: string,
        _branch?: string,
        _onProgress?: unknown,
      ) => {
        await fs.promises.cp(fixtureRepo, destDir, { recursive: true });
      },
    );
  });

  afterEach(() => {
    if (rawDb) closeDatabase(rawDb);
    refreshRuntimeStorageContext();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function installLifecycle(): SkillPackageLifecycleService {
    const db = new CanonicalSkillDB(rawDb);
    return new SkillPackageLifecycleService(
      createDesktopSkillPackageLifecycleDependencies(db as never),
    );
  }

  function getRow(id: string): Record<string, unknown> | undefined {
    return rawDb.prepare("SELECT * FROM skills WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
  }

  it("updates the sibling without claiming the poisoned repo-level identity", async () => {
    rawDb = initDatabase(path.join(root, "data", "prompthub.db"));
    const lifecycle = installLifecycle();

    const installRequest: SkillPackageOperationRequest = {
      operation: "install",
      registrySkill: { ...candidateSkill, source_id: undefined, source_id_ephemeral: undefined, version: "1.0.0", content: skillContent("1.0.0") },
      source: { kind: "remote-git", repoUrl: REPO_URL, branch: BRANCH, skillName: "dbs-action" },
      content: skillContent("1.0.0"),
      safetyScan: { mode: "disabled" },
      markAsBuiltin: true,
    };
    const installed = await lifecycle.run(installRequest);
    expect(installed.status).toBe("completed");
    const skillId = installed.status === "completed" ? installed.skill.id : "";
    expect(skillId).toBeTruthy();
    expect(getRow(skillId)?.source_id).toBe(DERIVED_PER_SKILL_ID);

    // The legacy poison: a sibling row already holds the repo-level hash.
    rawDb
      .prepare(
        `INSERT INTO skills (id, name, source_url, source_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run("sibling-poisoned", "dbs-xhs-title", REPO_URL, EPHEMERAL_REPO_LEVEL_ID, 0, 0);

    const updateRequest: SkillPackageOperationRequest = {
      operation: "update",
      skillId,
      registrySkill: candidateSkill,
      source: { kind: "remote-git", repoUrl: REPO_URL, branch: BRANCH, skillName: "dbs-action" },
      content: skillContent("1.0.1"),
      safetyScan: { mode: "disabled" },
      markAsBuiltin: true,
    };

    const result = await lifecycle.run(updateRequest);

    expect(result.status).toBe("completed");
    expect(result.skill.source_id).toBe(DERIVED_PER_SKILL_ID);
    expect(getRow(skillId)?.source_id).toBe(DERIVED_PER_SKILL_ID);
    expect(getRow("sibling-poisoned")?.source_id).toBe(
      EPHEMERAL_REPO_LEVEL_ID,
    );
  }, 120_000);
});
