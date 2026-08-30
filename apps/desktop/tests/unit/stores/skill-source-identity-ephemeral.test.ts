import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RegistrySkill, Skill } from "@agentshub/shared/types";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";
import {
  buildRegistrySourceMetadata,
  ensureRegistrySkillSourceId,
  findInstalledSkillSourceCandidate,
  refreshRegistrySkillBaselineIfNeeded,
} from "../../../src/renderer/stores/skill/skill-source-update-workflow";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";

/**
 * FR-SRC-001 (skill-source-identity-contract): the synthesized
 * installed-source candidate marks its computed identity as ephemeral, and
 * persistence sites skip `source_id` for ephemeral identities. The legacy
 * behavior persisted the repo-level hash and let the first refreshed sibling
 * claim the unique column for an entire multi-skill repository.
 */

const REPO_URL = "https://github.com/dontbesilent2025/dbskill";

function emptyState() {
  return {
    registrySkills: [],
    remoteStoreEntries: {},
  };
}

function repoRootSkill(overrides: Partial<Skill> = {}): Skill {
  return createSkillFixture({
    id: "skill-dbs-action",
    name: "dbs-action",
    source_url: REPO_URL,
    source_id: null,
    source_branch: null,
    source_directory: null,
    canonical_skill_path: null,
    ...overrides,
  });
}

describe("synthesized installed-source identity", () => {
  installWindowMocks();

  beforeEach(() => {
    localStorage.clear();
  });

  it("marks the computed identity ephemeral when the row has none", () => {
    const skill = repoRootSkill();
    const candidate = findInstalledSkillSourceCandidate(emptyState(), skill);

    expect(candidate).not.toBeNull();
    expect(candidate?.source_id).toBe(
      buildSkillSourceId({
        sourceType: "installed-source",
        sourceUrl: REPO_URL,
      }),
    );
    expect(candidate?.source_id_ephemeral).toBe(true);
  });

  it("does not mark identities read from the installed row", () => {
    const skill = repoRootSkill({ source_id: "clawhub-catalog-entry-id" });
    const candidate = findInstalledSkillSourceCandidate(emptyState(), skill);

    expect(candidate?.source_id).toBe("clawhub-catalog-entry-id");
    expect(candidate?.source_id_ephemeral).toBeUndefined();
  });

  it("omits source_id from refreshed metadata for ephemeral identities", () => {
    const ephemeral = findInstalledSkillSourceCandidate(
      emptyState(),
      repoRootSkill(),
    ) as RegistrySkill;
    const authoritative = findInstalledSkillSourceCandidate(
      emptyState(),
      repoRootSkill({ source_id: "clawhub-catalog-entry-id" }),
    ) as RegistrySkill;

    expect("source_id" in buildRegistrySourceMetadata(ephemeral)).toBe(false);
    expect(buildRegistrySourceMetadata(ephemeral).source_url).toBe(REPO_URL);
    expect(
      buildRegistrySourceMetadata(authoritative).source_id,
    ).toBe("clawhub-catalog-entry-id");
  });

  it("refreshes the baseline without writing the ephemeral source_id", async () => {
    const skill = repoRootSkill({
      installed_content_hash: "stale-hash",
    });
    const candidate = findInstalledSkillSourceCandidate(
      emptyState(),
      skill,
    ) as RegistrySkill;
    const updateSkill = vi.fn(async (_id: string, data: Partial<Skill>) =>
      createSkillFixture({ ...skill, ...data }),
    );

    await refreshRegistrySkillBaselineIfNeeded(
      {
        status: "up-to-date",
        skillId: skill.id,
        installedSkill: skill,
        registrySkill: candidate,
        remoteHash: "fresh-hash",
        remoteContent: skill.content ?? "",
        localModified: false,
        remoteChanged: false,
        shouldInitializeBaseline: false,
        hasStaleTargets: false,
      },
      updateSkill,
    );

    expect(updateSkill).toHaveBeenCalledTimes(1);
    const params = updateSkill.mock.calls[0][1] as Partial<Skill>;
    expect(params.source_id).toBeUndefined();
    expect(params.source_url).toBe(REPO_URL);
    expect(params.installed_content_hash).toBe("fresh-hash");
  });

  it("clears the ephemeral flag when a normalize step assigns an identity", () => {
    const flagged = {
      slug: "dbs-action",
      name: "dbs-action",
      description: "dbs",
      category: "general",
      author: "demo",
      source_url: REPO_URL,
      tags: [],
      version: "1.0.0",
      content: "# dbs",
      source_id: "ephemeral-hash",
      source_id_ephemeral: true,
    } as RegistrySkill & { source_id_ephemeral?: boolean };

    const ensured = ensureRegistrySkillSourceId(flagged);

    expect(ensured.source_id_ephemeral).toBeUndefined();
  });
});
