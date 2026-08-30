import { SKILL_PLATFORMS } from "@agentshub/shared/constants/platforms";

/**
 * Canonical id of the shared user-level Skill distribution target
 * (`~/.agents/skills`). Shared as the single contract constant so renderer
 * services and visibility logic do not hardcode the literal.
 */
export const SHARED_AGENT_SKILLS_TARGET_ID = "agent-skills-global";

export interface SharedSkillDistributionTarget {
  id: typeof SHARED_AGENT_SKILLS_TARGET_ID;
  kind: "shared";
  name: string;
  maturity: "experimental";
  relativePath: ".agents/skills";
  /**
   * Agents that natively read this directory as their Skill home (per
   * skills.sh ecosystem research, 2026-08: Warp). They must stay out of
   * SKILL_PLATFORMS — distributing to this target already serves them, and
   * a native platform entry would create duplicate-discovery ambiguity.
   */
  knownConsumers: readonly string[];
}

export const SHARED_SKILL_DISTRIBUTION_TARGETS: readonly SharedSkillDistributionTarget[] =
  [
    {
      id: SHARED_AGENT_SKILLS_TARGET_ID,
      kind: "shared",
      name: "Shared Agent Skills",
      maturity: "experimental",
      relativePath: ".agents/skills",
      knownConsumers: ["Warp"],
    },
  ];

export interface PlatformSkillDistributionTarget {
  id: string;
  kind: "platform";
  name: string;
  platformId: string;
}

export type SkillDistributionTarget =
  | SharedSkillDistributionTarget
  | PlatformSkillDistributionTarget;

export function getSkillDistributionTargets(): SkillDistributionTarget[] {
  return [
    ...SKILL_PLATFORMS.map((platform) => ({
      id: platform.id,
      kind: "platform" as const,
      name: platform.name,
      platformId: platform.id,
    })),
    ...SHARED_SKILL_DISTRIBUTION_TARGETS,
  ];
}
