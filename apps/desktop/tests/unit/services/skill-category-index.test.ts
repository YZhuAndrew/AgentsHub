import { describe, expect, it } from "vitest";
import type { Skill } from "@agentshub/shared/types";

import {
  buildSkillCategoryHierarchy,
  buildSkillCategoryIndex,
  getSkillAnalysisCategories,
  isSkillAnalyzed,
} from "../../../src/renderer/services/skill-category-index";

function makeSkill(
  id: string,
  overrides: Partial<Skill> = {},
): Skill {
  return {
    id,
    name: id,
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

describe("isSkillAnalyzed", () => {
  it("is true only when an analysis timestamp exists (0 included)", () => {
    expect(isSkillAnalyzed(makeSkill("a"))).toBe(false);
    expect(isSkillAnalyzed(makeSkill("a", { ai_analyzed_at: null }))).toBe(false);
    expect(isSkillAnalyzed(makeSkill("a", { ai_analyzed_at: 0 }))).toBe(true);
    expect(isSkillAnalyzed(makeSkill("a", { ai_analyzed_at: 123 }))).toBe(true);
  });
});

describe("getSkillAnalysisCategories", () => {
  it("tolerates missing and malformed category values", () => {
    expect(getSkillAnalysisCategories(makeSkill("a"))).toEqual([]);
    expect(
      getSkillAnalysisCategories(makeSkill("a", { ai_categories: undefined })),
    ).toEqual([]);
    expect(
      getSkillAnalysisCategories(makeSkill("a", { ai_categories: ["写作"] })),
    ).toEqual(["写作"]);
  });
});

describe("buildSkillCategoryIndex", () => {
  it("returns an empty index for an empty library", () => {
    const index = buildSkillCategoryIndex([]);
    expect(index.stats).toEqual({
      total: 0,
      analyzed: 0,
      unanalyzed: 0,
      categoryCount: 0,
    });
    expect(index.groups).toEqual([]);
    expect(index.unanalyzedSkillIds).toEqual([]);
  });

  it("groups multi-category skills into every matching group", () => {
    const writer = makeSkill("writer", {
      ai_analyzed_at: 1,
      ai_categories: ["写作", "排版"],
    });
    const artist = makeSkill("artist", {
      ai_analyzed_at: 2,
      ai_categories: ["生图配图"],
    });
    const layout = makeSkill("layout", {
      ai_analyzed_at: 3,
      ai_categories: ["排版"],
    });

    const index = buildSkillCategoryIndex([writer, artist, layout]);

    expect(index.stats).toEqual({
      total: 3,
      analyzed: 3,
      unanalyzed: 0,
      categoryCount: 3,
    });
    const byCategory = new Map(index.groups.map((g) => [g.category, g]));
    expect(byCategory.get("排版")).toMatchObject({ count: 2 });
    expect(byCategory.get("排版")!.skillIds.sort()).toEqual([
      "layout",
      "writer",
    ]);
    expect(byCategory.get("写作")).toMatchObject({
      count: 1,
      skillIds: ["writer"],
    });
    expect(byCategory.get("生图配图")).toMatchObject({
      count: 1,
      skillIds: ["artist"],
    });
  });

  it("collects unanalyzed skills separately", () => {
    const analyzed = makeSkill("a", {
      ai_analyzed_at: 1,
      ai_categories: ["写作"],
    });
    const unanalyzed = makeSkill("b");

    const index = buildSkillCategoryIndex([analyzed, unanalyzed]);

    expect(index.stats).toEqual({
      total: 2,
      analyzed: 1,
      unanalyzed: 1,
      categoryCount: 1,
    });
    expect(index.unanalyzedSkillIds).toEqual(["b"]);
  });

  it("sorts groups by count desc then by name", () => {
    const skills = [
      makeSkill("a", { ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill("b", { ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill("c", { ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill("d", { ai_analyzed_at: 1, ai_categories: ["排版"] }),
      makeSkill("e", { ai_analyzed_at: 1, ai_categories: ["生图配图"] }),
      makeSkill("f", { ai_analyzed_at: 1, ai_categories: ["办公"] }),
    ];

    const index = buildSkillCategoryIndex(skills);

    expect(index.groups.map((g) => g.category)).toEqual([
      "写作",
      "办公",
      "排版",
      "生图配图",
    ]);
    expect(index.groups.map((g) => g.count)).toEqual([3, 1, 1, 1]);
  });

  it("treats an analyzed skill without categories as analyzed but groupless", () => {
    const empty = makeSkill("empty", { ai_analyzed_at: 1, ai_categories: [] });
    const index = buildSkillCategoryIndex([empty]);
    expect(index.stats).toEqual({
      total: 1,
      analyzed: 1,
      unanalyzed: 0,
      categoryCount: 0,
    });
    expect(index.groups).toEqual([]);
  });
});

describe("buildSkillCategoryHierarchy", () => {
  it("returns an empty list for an index without groups", () => {
    expect(buildSkillCategoryHierarchy(buildSkillCategoryIndex([]))).toEqual(
      [],
    );
  });

  it("treats flat categories as childless majors", () => {
    const index = buildSkillCategoryIndex([
      makeSkill("w", { ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill("l", { ai_analyzed_at: 2, ai_categories: ["排版"] }),
    ]);
    expect(buildSkillCategoryHierarchy(index)).toEqual([
      {
        major: "排版",
        count: 1,
        skillIds: ["l"],
        minors: [],
      },
      {
        major: "写作",
        count: 1,
        skillIds: ["w"],
        minors: [],
      },
    ]);
  });

  it("counts a major once per skill even when several minors match", () => {
    const index = buildSkillCategoryIndex([
      makeSkill("a", {
        ai_analyzed_at: 1,
        ai_categories: ["写作/博客", "写作/文档"],
      }),
      makeSkill("b", { ai_analyzed_at: 2, ai_categories: ["写作"] }),
    ]);
    const hierarchy = buildSkillCategoryHierarchy(index);
    expect(hierarchy).toHaveLength(1);
    const major = hierarchy[0];
    expect(major.major).toBe("写作");
    expect(major.count).toBe(2);
    expect(major.skillIds.sort()).toEqual(["a", "b"]);
    expect(major.minors).toEqual([
      { path: "写作/博客", minor: "博客", count: 1, skillIds: ["a"] },
      { path: "写作/文档", minor: "文档", count: 1, skillIds: ["a"] },
    ]);
  });

  it("sorts majors and minors by count desc then name", () => {
    const index = buildSkillCategoryIndex([
      makeSkill("1", { ai_analyzed_at: 1, ai_categories: ["写作/文档"] }),
      makeSkill("2", { ai_analyzed_at: 2, ai_categories: ["写作/博客"] }),
      makeSkill("3", { ai_analyzed_at: 3, ai_categories: ["代码开发"] }),
      makeSkill("4", { ai_analyzed_at: 4, ai_categories: ["代码开发"] }),
      makeSkill("5", { ai_analyzed_at: 5, ai_categories: ["代码开发"] }),
    ]);
    const hierarchy = buildSkillCategoryHierarchy(index);
    expect(hierarchy.map((node) => node.major)).toEqual(["代码开发", "写作"]);
    const writing = hierarchy.find((node) => node.major === "写作");
    expect(writing?.minors.map((minor) => minor.minor)).toEqual([
      "博客",
      "文档",
    ]);
  });
});
