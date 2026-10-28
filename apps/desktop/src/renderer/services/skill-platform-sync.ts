import type {
  Skill,
  SkillInstallMode,
  SkillPlatformInstallResult,
} from "@agentshub/shared/types";

import { extractDeployDirtyTarget } from "./skill-deploy-dirty-target";

export type { SkillInstallMode } from "@agentshub/shared/types";

export interface BatchSkillSyncFallback {
  skillId: string;
  platformId: string;
  requestedMode: SkillInstallMode;
  effectiveMode: SkillInstallMode;
  reason: string;
}

export interface BatchSkillSyncFailure {
  skillId: string;
  platformId: string;
  reason: string;
}

export interface BatchSkillSyncDirtyTarget {
  skillId: string;
  platformId: string;
  targetPath: string;
}

export interface BatchSkillSyncProgress {
  current: number;
  total: number;
  skillId: string;
  platformId: string;
}

export interface BatchSkillSyncResult {
  successCount: number;
  totalCount: number;
  failures: BatchSkillSyncFailure[];
  fallbacks: BatchSkillSyncFallback[];
  /**
   * Deployment targets modified outside AgentsHub deploys. Batch syncs never
   * overwrite them silently; they are reported so the user can decide.
   */
  dirty: BatchSkillSyncDirtyTarget[];
}

function isCopyFallback(
  result: SkillPlatformInstallResult | void,
): result is SkillPlatformInstallResult & {
  requestedMode: "symlink";
  effectiveMode: "copy";
  fallbackReason: string;
} {
  return (
    typeof result === "object" &&
    result !== null &&
    result.requestedMode === "symlink" &&
    result.effectiveMode === "copy" &&
    typeof result.fallbackReason === "string" &&
    result.fallbackReason.length > 0
  );
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function syncSkillsToPlatforms(
  skills: Skill[],
  platformIds: string[],
  installMode: SkillInstallMode,
  onProgress?: (progress: BatchSkillSyncProgress) => void,
): Promise<BatchSkillSyncResult> {
  if (skills.length === 0 || platformIds.length === 0) {
    return { successCount: 0, totalCount: 0, failures: [], fallbacks: [], dirty: [] };
  }

  const totalCount = skills.length * platformIds.length;
  let current = 0;
  let successCount = 0;
  const failures: BatchSkillSyncFailure[] = [];
  const fallbacks: BatchSkillSyncFallback[] = [];
  const dirty: BatchSkillSyncDirtyTarget[] = [];

  for (const skill of skills) {
    const skillMdContent = await window.api.skill.export(skill.id, "skillmd");

    for (const platformId of platformIds) {
      current += 1;
      onProgress?.({
        current,
        total: totalCount,
        skillId: skill.id,
        platformId,
      });

        try {
          const result =
            installMode === "symlink"
              ? await window.api.skill.installMdSymlink(
                  skill.id,
                  skillMdContent,
                  platformId,
                )
              : await window.api.skill.installMd(
                  skill.id,
                  skillMdContent,
                  platformId,
                );
          const dirtyTarget = extractDeployDirtyTarget(result);
          if (dirtyTarget) {
            dirty.push({
              skillId: skill.id,
              platformId,
              targetPath: dirtyTarget.targetPath,
            });
            continue;
          }
          if (installMode === "symlink" && result && isCopyFallback(result)) {
            fallbacks.push({
              skillId: skill.id,
              platformId,
              requestedMode: result.requestedMode,
              effectiveMode: result.effectiveMode,
              reason: result.fallbackReason,
            });
          }
          successCount += 1;
      } catch (error) {
        failures.push({
          skillId: skill.id,
          platformId,
          reason: getErrorMessage(error),
        });
      }
    }
  }

  return {
    successCount,
    totalCount,
    failures,
    fallbacks,
    dirty,
  };
}

export async function unsyncSkillsFromPlatforms(
  skills: Skill[],
  platformIds: string[],
  onProgress?: (progress: BatchSkillSyncProgress) => void,
): Promise<BatchSkillSyncResult> {
  if (skills.length === 0 || platformIds.length === 0) {
    return { successCount: 0, totalCount: 0, failures: [], fallbacks: [], dirty: [] };
  }

  const totalCount = skills.length * platformIds.length;
  let current = 0;
  let successCount = 0;
  const failures: BatchSkillSyncFailure[] = [];

  for (const skill of skills) {
    for (const platformId of platformIds) {
      current += 1;
      onProgress?.({
        current,
        total: totalCount,
        skillId: skill.id,
        platformId,
      });

      try {
        await window.api.skill.uninstallMd(skill.id, platformId);
        successCount += 1;
      } catch (error) {
        failures.push({
          skillId: skill.id,
          platformId,
          reason: getErrorMessage(error),
        });
      }
    }
  }

  return {
    successCount,
    totalCount,
    failures,
    fallbacks: [],
    dirty: [],
  };
}
