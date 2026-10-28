import type { Skill, SkillStoreSource } from "@agentshub/shared/types";

import {
  isGitHubStoreSource,
  isSkillBoundToGitStoreSource,
  listGitHubStoreSources,
} from "../../services/skill-store-source";
import { isLinkedLocalSkill } from "../../services/skill-source-resolver";

/** One installed skill bound to one of the user's GitHub repo sources. */
export interface MyRepoSkillEntry {
  skill: Skill;
  /** Update-check status key driving the badge; null when never checked. */
  status: string | null;
  /** True when the skill lives in an external directory (publish unsupported). */
  linkedLocal: boolean;
}

/**
 * Group installed skills by their GitHub repo source. Skills that match no
 * GitHub source are omitted; sources keep their configured order.
 */
export function groupSkillsByGithubSource(
  skills: Skill[],
  customStoreSources: SkillStoreSource[],
): Array<{ source: SkillStoreSource; entries: MyRepoSkillEntry[] }> {
  const sources = listGitHubStoreSources(customStoreSources);
  return sources.map((source) => ({
    source,
    entries: skills
      .filter((skill) => isSkillBoundToGitStoreSource(skill, source))
      .map((skill) => ({
        skill,
        status: null,
        linkedLocal: isLinkedLocalSkill(skill),
      })),
  }));
}

/**
 * Statuses that make a publish meaningful up front. `conflict` still allows
 * publishing but the dialog shows a warning; other states go through the
 * preview which reports up-to-date accurately.
 */
export function isPublishEncouragedStatus(status: string | null): boolean {
  return status === "local-modified" || status === "conflict";
}

/** True when the view has anything to show for a source. */
export function hasGithubSources(
  customStoreSources: SkillStoreSource[],
): boolean {
  return customStoreSources.some(isGitHubStoreSource);
}
