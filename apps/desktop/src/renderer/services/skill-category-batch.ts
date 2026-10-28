import type { Skill } from "@agentshub/shared/types";

import { matchesCategoryScope } from "@agentshub/shared/utils/skill-category-path";

/**
 * Client-side batch category editing for the skill index management page.
 * Reuses the per-skill `setSkillAnalysis` IPC in a sequential loop instead of
 * introducing a new batch contract: each write is independently atomic, one
 * failure never blocks the rest, and the summary reports both counters.
 */

export interface CategoryBatchSummary {
  updated: number;
  failed: number;
}

export interface CategoryBatchDeps {
  /** Resolve the current skill row for an id; unknown ids count as failures. */
  getSkill: (skillId: string) => Skill | undefined;
  setSkillAnalysis: (
    skillId: string,
    params: { aiCategories: string[] },
  ) => Promise<unknown>;
}

/** Append a category unless already present (same array when unchanged). */
export function addCategoryToCategories(
  categories: string[],
  category: string,
): string[] {
  if (categories.includes(category)) {
    return categories;
  }
  return [...categories, category];
}

/** Drop a category (no-op when absent). */
export function removeCategoryFromCategories(
  categories: string[],
  category: string,
): string[] {
  return categories.filter((item) => item !== category);
}

/**
 * Remove a scope (exact path plus, for a major scope, every descendant
 * path). Used by "delete category" on a hierarchy node.
 */
export function removeCategoryScopeInCategories(
  categories: string[],
  scope: string,
): string[] {
  return categories.filter(
    (category) => !matchesCategoryScope([category], scope),
  );
}

/**
 * Rewrite a major rename across paths: the flat major and every
 * "major/minor" descendant move to the new major prefix, which naturally
 * merges into an existing target major. No-op when target equals source.
 */
export function renameMajorInCategories(
  categories: string[],
  from: string,
  to: string,
): string[] {
  if (from === to) {
    return categories;
  }
  return categories.map((category) => {
    if (category === from) {
      return to;
    }
    if (category.startsWith(`${from}/`)) {
      return `${to}${category.slice(from.length)}`;
    }
    return category;
  });
}

/**
 * Apply a pure category transform to every listed skill sequentially.
 * A rejected write counts as a failure and the loop continues; unknown skill
 * ids also count as failures.
 */
export async function applyCategoryTransformToSkills(
  skillIds: string[],
  transform: (categories: string[]) => string[],
  deps: CategoryBatchDeps,
): Promise<CategoryBatchSummary> {
  let updated = 0;
  let failed = 0;
  for (const skillId of skillIds) {
    const skill = deps.getSkill(skillId);
    if (!skill) {
      failed += 1;
      continue;
    }
    const categories = Array.isArray(skill.ai_categories)
      ? skill.ai_categories
      : [];
    try {
      await deps.setSkillAnalysis(skillId, {
        aiCategories: transform(categories),
      });
      updated += 1;
    } catch {
      failed += 1;
    }
  }
  return { updated, failed };
}
