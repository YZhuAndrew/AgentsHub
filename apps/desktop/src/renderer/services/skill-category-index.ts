import type { Skill } from "@agentshub/shared/types";

import { splitCategoryPath } from "@agentshub/shared/utils/skill-category-path";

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

export interface SkillCategoryMinorNode {
  /** Full "major/minor" path as stored on the skill. */
  path: string;
  minor: string;
  count: number;
  skillIds: string[];
}

export interface SkillCategoryMajorNode {
  major: string;
  /** Skills tagged with the major itself or any of its minors (deduped). */
  count: number;
  skillIds: string[];
  minors: SkillCategoryMinorNode[];
}

/**
 * Aggregate the flat exact-path groups into a two-level tree (major →
 * minors). A major counts each skill once no matter how many of its paths
 * tag that skill; minors keep exact-path membership. Both levels sort by
 * count descending, then name.
 */
export function buildSkillCategoryHierarchy(
  index: SkillCategoryIndex,
): SkillCategoryMajorNode[] {
  interface MajorBucket {
    skillIds: Set<string>;
    minors: Map<string, SkillCategoryMinorNode>;
  }

  const majors = new Map<string, MajorBucket>();
  for (const group of index.groups) {
    const { major, minor } = splitCategoryPath(group.category);
    if (!major) continue;
    let bucket = majors.get(major);
    if (!bucket) {
      bucket = { skillIds: new Set<string>(), minors: new Map() };
      majors.set(major, bucket);
    }
    for (const skillId of group.skillIds) {
      bucket.skillIds.add(skillId);
    }
    if (!minor) continue;
    const existing = bucket.minors.get(group.category);
    if (existing) {
      existing.skillIds.push(...group.skillIds);
      existing.count += group.count;
    } else {
      bucket.minors.set(group.category, {
        path: group.category,
        minor,
        count: group.count,
        skillIds: [...group.skillIds],
      });
    }
  }

  const sortSkillIds = (a: string, b: string) => a.localeCompare(b);
  return [...majors.entries()]
    .map(([major, bucket]) => ({
      major,
      count: bucket.skillIds.size,
      skillIds: [...bucket.skillIds].sort(sortSkillIds),
      minors: [...bucket.minors.values()]
        .map((minorNode) => ({
          ...minorNode,
          skillIds: [...minorNode.skillIds].sort(sortSkillIds),
        }))
        .sort((a, b) => {
          if (b.count !== a.count) return b.count - a.count;
          return a.minor.localeCompare(b.minor, "zh");
        }),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.major.localeCompare(b.major, "zh");
    });
}
