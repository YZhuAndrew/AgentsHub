import { describe, expect, it } from "vitest";

import type { Skill, SkillStoreSource } from "@agentshub/shared/types";

import {
  groupSkillsByGithubSource,
  hasGithubSources,
  isPublishEncouragedStatus,
} from "../../../src/renderer/components/skill/skill-my-repos-view-model";
import { isLinkedLocalSkill } from "../../../src/renderer/services/skill-source-resolver";
import { vi } from "vitest";

function makeSkill(overrides: Partial<Skill>): Skill {
  return {
    id: overrides.id ?? "skill-1",
    name: overrides.name ?? "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

function makeSource(
  overrides: Partial<SkillStoreSource> & Pick<SkillStoreSource, "id" | "url">,
): SkillStoreSource {
  return {
    name: overrides.id,
    type: "git-repo",
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

vi.mock(
  "../../../src/renderer/services/skill-source-resolver",
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("../../../src/renderer/services/skill-source-resolver")
    >();
    return {
      ...actual,
      isLinkedLocalSkill: (skill: Skill) =>
        skill.local_repo_path === "/external/writer",
    };
  },
);

describe("groupSkillsByGithubSource", () => {
  it("groups installed skills under their matching GitHub source only", () => {
    const sources = [
      makeSource({ id: "a", url: "https://github.com/me/skills", order: 1 }),
      makeSource({
        id: "b",
        url: "https://github.com/me/other",
        branch: "main",
        directory: "packages",
        order: 2,
      }),
      makeSource({ id: "c", url: "https://gitlab.com/me/repo", order: 3 }),
    ];
    const skills = [
      makeSkill({
        id: "s-a",
        source_url: "https://github.com/me/skills/tree/main/skills/writer",
      }),
      makeSkill({
        id: "s-b",
        source_url: "https://github.com/me/other/tree/main/packages/helper",
        source_branch: "main",
        source_directory: "packages/helper",
      }),
      makeSkill({
        id: "s-mismatch-branch",
        source_url: "https://github.com/me/other/tree/dev/packages/other",
      }),
      makeSkill({
        id: "s-gitlab",
        source_url: "https://gitlab.com/me/repo/tree/main/x",
      }),
    ];
    const groups = groupSkillsByGithubSource(skills, sources);
    // Non-GitHub custom sources never appear in "my repos".
    expect(groups.map((group) => group.source.id)).toEqual(["a", "b"]);
    expect(groups[0].entries.map((entry) => entry.skill.id)).toEqual(["s-a"]);
    expect(groups[1].entries.map((entry) => entry.skill.id)).toEqual(["s-b"]);
  });

  it("marks skills pointing at an external directory as linked-local", () => {
    const sources = [
      makeSource({ id: "a", url: "https://github.com/me/skills" }),
    ];
    const groups = groupSkillsByGithubSource(
      [
        makeSkill({
          id: "linked",
          source_url: "https://github.com/me/skills/tree/main/writer",
          local_repo_path: "/external/writer",
        }),
      ],
      sources,
    );
    expect(groups[0].entries[0].linkedLocal).toBe(true);
    expect(isLinkedLocalSkill(groups[0].entries[0].skill)).toBe(true);
  });

  it("reports publish encouragement only for local-modified and conflict", () => {
    expect(isPublishEncouragedStatus("local-modified")).toBe(true);
    expect(isPublishEncouragedStatus("conflict")).toBe(true);
    expect(isPublishEncouragedStatus("up-to-date")).toBe(false);
    expect(isPublishEncouragedStatus(null)).toBe(false);
  });

  it("detects whether any GitHub source exists", () => {
    expect(hasGithubSources([makeSource({ id: "a", url: "https://github.com/a/b" })])).toBe(true);
    expect(hasGithubSources([makeSource({ id: "c", url: "https://gitlab.com/a/b" })])).toBe(false);
    expect(hasGithubSources([])).toBe(false);
  });
});
