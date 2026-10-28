import { describe, expect, it, vi } from "vitest";

import type { Skill } from "@agentshub/shared/types";

import {
  addCategoryToCategories,
  applyCategoryTransformToSkills,
  removeCategoryFromCategories,
  removeCategoryScopeInCategories,
  renameMajorInCategories,
} from "../../../src/renderer/services/skill-category-batch";

function makeSkill(overrides: Partial<Skill> & { id: string }): Skill {
  return {
    name: overrides.id,
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

function makeDeps(skills: Skill[]) {
  const setSkillAnalysis = vi.fn(async (skillId: string, params) =>
    makeSkill({ id: skillId, ai_categories: params.aiCategories }),
  );
  return {
    deps: {
      getSkill: (id: string) => skills.find((skill) => skill.id === id),
      setSkillAnalysis,
    },
    setSkillAnalysis,
  };
}

describe("addCategoryToCategories", () => {
  it("appends a new category", () => {
    expect(addCategoryToCategories(["写作"], "效率")).toEqual([
      "写作",
      "效率",
    ]);
  });

  it("is idempotent when the category already exists", () => {
    const categories = ["写作", "效率"];
    expect(addCategoryToCategories(categories, "效率")).toBe(categories);
  });

  it("handles an empty category list", () => {
    expect(addCategoryToCategories([], "效率")).toEqual(["效率"]);
  });
});

describe("removeCategoryFromCategories", () => {
  it("removes only the target category", () => {
    expect(
      removeCategoryFromCategories(["写作", "排版"], "写作"),
    ).toEqual(["排版"]);
  });

  it("returns an empty list when it was the only category", () => {
    expect(removeCategoryFromCategories(["写作"], "写作")).toEqual([]);
  });

  it("is a no-op when the category is absent", () => {
    expect(removeCategoryFromCategories(["排版"], "写作")).toEqual([
      "排版",
    ]);
  });
});

describe("applyCategoryTransformToSkills", () => {
  it("applies the transform to every listed skill", async () => {
    const skills = [
      makeSkill({ id: "a", ai_categories: ["写作"] }),
      makeSkill({ id: "b", ai_categories: ["排版"] }),
    ];
    const { deps, setSkillAnalysis } = makeDeps(skills);

    const summary = await applyCategoryTransformToSkills(
      ["a", "b"],
      (categories) => addCategoryToCategories(categories, "效率"),
      deps,
    );

    expect(summary).toEqual({ updated: 2, failed: 0 });
    expect(setSkillAnalysis).toHaveBeenCalledTimes(2);
    expect(setSkillAnalysis).toHaveBeenNthCalledWith(1, "a", {
      aiCategories: ["写作", "效率"],
    });
    expect(setSkillAnalysis).toHaveBeenNthCalledWith(2, "b", {
      aiCategories: ["排版", "效率"],
    });
  });

  it("keeps applying when one skill write fails and counts the failure", async () => {
    const skills = [
      makeSkill({ id: "a", ai_categories: ["写作"] }),
      makeSkill({ id: "b", ai_categories: ["写作"] }),
    ];
    const setSkillAnalysis = vi.fn(async (skillId: string, params) => {
      if (skillId === "a") throw new Error("write failed");
      return makeSkill({ id: skillId, ai_categories: params.aiCategories });
    });
    const deps = {
      getSkill: (id: string) => skills.find((skill) => skill.id === id),
      setSkillAnalysis,
    };

    const summary = await applyCategoryTransformToSkills(
      ["a", "b"],
      (categories) => removeCategoryFromCategories(categories, "写作"),
      deps,
    );

    expect(summary).toEqual({ updated: 1, failed: 1 });
    expect(setSkillAnalysis).toHaveBeenCalledTimes(2);
  });

  it("counts unknown skill ids as failures without calling the writer", async () => {
    const { deps, setSkillAnalysis } = makeDeps([]);

    const summary = await applyCategoryTransformToSkills(
      ["missing"],
      (categories) => categories,
      deps,
    );

    expect(summary).toEqual({ updated: 0, failed: 1 });
    expect(setSkillAnalysis).not.toHaveBeenCalled();
  });

  it("respects an empty id list", async () => {
    const { deps, setSkillAnalysis } = makeDeps([]);

    const summary = await applyCategoryTransformToSkills(
      [],
      (categories) => categories,
      deps,
    );

    expect(summary).toEqual({ updated: 0, failed: 0 });
    expect(setSkillAnalysis).not.toHaveBeenCalled();
  });
});

describe("removeCategoryScopeInCategories", () => {
  it("removes the exact scope and all descendant paths", () => {
    expect(
      removeCategoryScopeInCategories(
        ["写作", "写作/博客", "写作/文档", "排版"],
        "写作",
      ),
    ).toEqual(["排版"]);
  });

  it("removes only the exact path when the scope is a minor", () => {
    expect(
      removeCategoryScopeInCategories(["写作/博客", "写作/文档"], "写作/博客"),
    ).toEqual(["写作/文档"]);
  });

  it("respects the separator for the prefix check", () => {
    expect(
      removeCategoryScopeInCategories(["写作x/博客"], "写作"),
    ).toEqual(["写作x/博客"]);
  });

  it("returns a new empty array when everything matched", () => {
    expect(removeCategoryScopeInCategories(["写作/博客"], "写作")).toEqual([]);
  });
});

describe("renameMajorInCategories", () => {
  it("rewrites the flat major", () => {
    expect(renameMajorInCategories(["写作", "排版"], "写作", "文案")).toEqual([
      "文案",
      "排版",
    ]);
  });

  it("rewrites descendant paths keeping the minor segment", () => {
    expect(
      renameMajorInCategories(["写作/博客", "写作/文档"], "写作", "文案"),
    ).toEqual(["文案/博客", "文案/文档"]);
  });

  it("merges into an existing target major", () => {
    expect(
      renameMajorInCategories(["写作/博客", "文案"], "写作", "文案"),
    ).toEqual(["文案/博客", "文案"]);
  });

  it("returns the same array when target equals source", () => {
    const categories = ["写作/博客"];
    expect(renameMajorInCategories(categories, "写作", "写作")).toBe(
      categories,
    );
  });

  it("is a no-op for unrelated categories", () => {
    expect(
      renameMajorInCategories(["排版"], "写作", "文案"),
    ).toEqual(["排版"]);
  });
});
