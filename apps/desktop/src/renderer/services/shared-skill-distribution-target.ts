import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import {
  SHARED_AGENT_SKILLS_TARGET_ID,
  SHARED_SKILL_DISTRIBUTION_TARGETS,
} from "@agentshub/shared/constants/skill-distribution-targets";
import type { TFunction } from "i18next";

export const SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET: SkillPlatform = {
  id: SHARED_AGENT_SKILLS_TARGET_ID,
  name: "Shared Agent Skills",
  icon: "Share2",
  rootDir: {
    darwin: "~/.agents/skills",
    linux: "~/.agents/skills",
    win32: "%USERPROFILE%/.agents/skills",
  },
  skillsRelativePath: "",
  isConfigured: true,
};

export function appendSharedSkillDistributionTarget(
  platforms: SkillPlatform[],
): SkillPlatform[] {
  return platforms.some(
    (platform) => platform.id === SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET.id,
  )
    ? platforms
    : [...platforms, SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET];
}

export function getSkillDistributionTargetName(
  platform: SkillPlatform,
  t: TFunction,
): string {
  if (platform.id !== SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET.id) {
    return platform.name;
  }
  // Surface which agents natively read the shared directory so users see
  // that distributing here already covers them (e.g. Warp). These consumers
  // deliberately stay out of SKILL_PLATFORMS to avoid duplicate discovery.
  const consumers =
    SHARED_SKILL_DISTRIBUTION_TARGETS.find(
      (target) => target.id === SHARED_AGENT_SKILLS_TARGET_ID,
    )?.knownConsumers ?? [];
  if (consumers.length === 0) {
    return t("skill.sharedTargetLabel", "Shared Agent Skills");
  }
  return t("skill.sharedTargetLabelWithConsumers", {
    consumers: consumers.join(", "),
    defaultValue: "Shared Agent Skills ({{consumers}})",
  });
}
