import type { Skill } from "@agentshub/shared/types";

/**
 * Pure aggregation for the skill category-analysis index view. All data is
 * derived from the loaded skill list (DB rows already carry the AI analysis
 * fields), so the store stays the single source of truth.
 */

export interface SkillCategoryGroup {
  category: string;
  count: number;
  skillIds: string[];
}

export interface SkillCategoryIndexStats {
  total: number;
  analyzed: number;
  unanalyzed: number;
  categoryCount: number;
}

export interface SkillCategoryIndex {
  stats: SkillCategoryIndexStats;
  /** Sorted by count desc, then category name (locale-aware). */
  groups: SkillCategoryGroup[];
  unanalyzedSkillIds: string[];
}

/** A skill counts as analyzed when an analysis timestamp exists. */
export function isSkillAnalyzed(skill: Skill): boolean {
  return skill.ai_analyzed_at != null;
}

/** Categories of a skill; tolerant of missing or malformed values. */
export function getSkillAnalysisCategories(skill: Skill): string[] {
  return Array.isArray(skill.ai_categories) ? skill.ai_categories : [];
}

/**
 * Build the category index from the loaded skills. A skill with multiple
 * categories appears in every matching group. Group order is deterministic:
 * count descending, then locale-aware category name.
 */
export function buildSkillCategoryIndex(skills: Skill[]): SkillCategoryIndex {
  const categoriesById = new Map<string, string[]>();
  const counts = new Map<string, number>();
  const unanalyzedSkillIds: string[] = [];

  for (const skill of skills) {
    if (!isSkillAnalyzed(skill)) {
      unanalyzedSkillIds.push(skill.id);
      continue;
    }
    const categories = getSkillAnalysisCategories(skill);
    categoriesById.set(skill.id, categories);
    for (const category of categories) {
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
  }

  const skillIdsByCategory = new Map<string, string[]>();
  for (const [skillId, categories] of categoriesById) {
    for (const category of categories) {
      const ids = skillIdsByCategory.get(category);
      if (ids) {
        ids.push(skillId);
      } else {
        skillIdsByCategory.set(category, [skillId]);
      }
    }
  }

  const groups: SkillCategoryGroup[] = Array.from(counts.entries())
    .map(([category, count]) => ({
      category,
      count,
      skillIds: skillIdsByCategory.get(category) ?? [],
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.category.localeCompare(b.category, "zh");
    });

  return {
    stats: {
      total: skills.length,
      analyzed: categoriesById.size,
      unanalyzed: unanalyzedSkillIds.length,
      categoryCount: groups.length,
    },
    groups,
    unanalyzedSkillIds,
  };
}
