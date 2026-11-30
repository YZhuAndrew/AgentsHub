import { useCallback, useEffect, useMemo, useState } from "react";

import { useTranslation } from "react-i18next";
import { useSkillDistributionReviewStore } from "../../stores/skill/distribution-review.store";import type {
  Skill,
  SkillInstallMode,
  SkillPlatformInstallStatusMap,
  SkillPlatformInstallResult,
} from "@agentshub/shared/types";
import {
  DEFAULT_SKILL_PLATFORM_ORDER,
  type SkillPlatform,
} from "@agentshub/shared/constants/platforms";
import { useSkillStore } from "../../stores/skill.store";
import { useSettingsStore } from "../../stores/settings.store";
import { getRuntimeCapabilities } from "../../runtime";
import { filterEnabledPlatforms } from "../../services/platform-visibility";
import { extractDeployDirtyTarget } from "../../services/skill-deploy-dirty-target";
import { appendSharedSkillDistributionTarget } from "../../services/shared-skill-distribution-target";

export type { SkillInstallMode } from "@agentshub/shared/types";

export interface BatchInstallFallback {
  platformId: string;
  requestedMode: SkillInstallMode;
  effectiveMode: SkillInstallMode;
  reason: string;
}

export interface BatchInstallFailure {
  platformId: string;
  /** Localized human-readable reason, if one can be derived. */
  reason: string;
}

export interface BatchInstallResult {
  successCount: number;
  totalCount: number;
  /**
   * Per-platform failures. Previously these were console.error'd and then
   * silently discarded, so users who hit install errors (most commonly on
   * Windows without Developer Mode, triggering EPERM on `fs.symlink`) saw
   * a mismatched success toast and had no way to know what went wrong.
   * See #93.
   */
  failures: BatchInstallFailure[];
  fallbacks: BatchInstallFallback[];
  /**
   * Deployment targets modified outside AgentsHub deploys. Batch installs
   * never overwrite them silently; they are reported so the user can decide.
   */
  dirty: BatchInstallDirtyTarget[];
}

export interface BatchInstallDirtyTarget {
  platformId: string;
  targetPath: string;
}

export function resolveSkillPlatformOrder(
  availablePlatformIds: string[],
  preferredOrder: string[],
): string[] {
  const defaultOrder: readonly string[] = DEFAULT_SKILL_PLATFORM_ORDER;
  const availableIds = new Set(availablePlatformIds);
  const orderedIds = Array.from(new Set(preferredOrder)).filter((platformId) =>
    availableIds.has(platformId),
  );
  const preferredIdSet = new Set(orderedIds);
  const orderedIdSet = new Set(orderedIds);

  for (const platformId of defaultOrder) {
    if (!availableIds.has(platformId) || orderedIdSet.has(platformId)) continue;

    const defaultIndex = defaultOrder.indexOf(platformId);
    const predecessor = defaultOrder
      .slice(0, defaultIndex)
      .reverse()
      .find((candidate) => preferredIdSet.has(candidate));
    const predecessorIndex = predecessor ? orderedIds.indexOf(predecessor) : -1;
    const successor = orderedIds
      .slice(predecessorIndex + 1)
      .find((candidate) => preferredIdSet.has(candidate));
    const successorDefaultIndex = successor
      ? defaultOrder.indexOf(successor)
      : -1;
    let insertionIndex =
      predecessorIndex >= 0 &&
      (successorDefaultIndex < 0 || successorDefaultIndex > defaultIndex)
        ? predecessorIndex + 1
        : orderedIds.length;

    while (
      insertionIndex < orderedIds.length &&
      !preferredIdSet.has(orderedIds[insertionIndex]) &&
      defaultOrder.indexOf(orderedIds[insertionIndex]) < defaultIndex
    ) {
      insertionIndex += 1;
    }

    orderedIds.splice(insertionIndex, 0, platformId);
    orderedIdSet.add(platformId);
  }

  for (const platformId of availablePlatformIds) {
    if (orderedIdSet.has(platformId)) continue;
    orderedIds.push(platformId);
    orderedIdSet.add(platformId);
  }

  return orderedIds;
}

export function isCopyFallback(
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

export function sortSkillPlatformsByPreference(
  platforms: SkillPlatform[],
  preferredOrder: string[],
): SkillPlatform[] {
  const effectiveOrder = resolveSkillPlatformOrder(
    platforms.map((platform) => platform.id),
    preferredOrder,
  );

  if (effectiveOrder.length === 0) {
    return platforms;
  }

  const preferredIndex = new Map(
    effectiveOrder.map((platformId, index) => [platformId, index]),
  );

  return [...platforms].sort((left, right) => {
    const leftIndex = preferredIndex.get(left.id);
    const rightIndex = preferredIndex.get(right.id);

    if (leftIndex != null && rightIndex != null) {
      return leftIndex - rightIndex;
    }
    if (leftIndex != null) {
      return -1;
    }
    if (rightIndex != null) {
      return 1;
    }
    return 0;
  });
}

/**
 * Drop platforms reported as installed from an existing selection. Returns
 * the same Set reference when nothing needs pruning so React state updates
 * bail out for unchanged selections.
 */
function pruneInstalledPlatforms(
  selection: Set<string>,
  status: Record<string, boolean>,
): Set<string> {
  let pruned: Set<string> | null = null;
  for (const platformId of selection) {
    if (status[platformId]) {
      if (pruned === null) {
        pruned = new Set(selection);
      }
      pruned.delete(platformId);
    }
  }
  return pruned ?? selection;
}

export function useSkillPlatform(
  skill: Skill | null | undefined,
  installMode: SkillInstallMode,
) {
  const { t } = useTranslation();
  const loadDeployedStatus = useSkillStore((state) => state.loadDeployedStatus);
  const bumpSkillPlatformStatusVersion = useSkillStore(
    (state) => state.bumpSkillPlatformStatusVersion,
  );
  const skillPlatformOrder =
    useSettingsStore((state) => state.skillPlatformOrder) ?? [];
  const disabledPlatformIds =
    useSettingsStore((state) => state.disabledPlatformIds) ?? [];
  const runtimeCapabilities = getRuntimeCapabilities();
  const [supportedPlatforms, setSupportedPlatforms] = useState<SkillPlatform[]>(
    [],
  );
  const [detectedPlatforms, setDetectedPlatforms] = useState<string[]>([]);
  const [installStatus, setInstallStatus] = useState<Record<string, boolean>>(
    {},
  );
  const [installDetails, setInstallDetails] =
    useState<SkillPlatformInstallStatusMap>({});
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(
    new Set(),
  );
  const [isBatchInstalling, setIsBatchInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  const loadPlatforms = useCallback(async () => {
    if (!runtimeCapabilities.skillPlatformIntegration) {
      setSupportedPlatforms([]);
      setDetectedPlatforms([]);
      return;
    }

    const [platforms, detected] = await Promise.all([
      window.api.skill.getSupportedPlatforms(),
      window.api.skill.detectPlatforms(),
    ]);
    setSupportedPlatforms(appendSharedSkillDistributionTarget(platforms));
    setDetectedPlatforms(detected);
  }, [runtimeCapabilities.skillPlatformIntegration]);

  // Refreshes must survive store object-identity churn for the same skill:
  // the renderer store replaces skill objects on unrelated writes (repo sync,
  // safety report saves), and re-keying the refresh on the object cleared the
  // user's in-progress platform selection. The skill id is the stable key.
  // A mere detail-view open relies on the deployed-status TTL; only actual
  // install/uninstall mutations force the full-library deployed refresh.
  const refreshInstallStatus = useCallback(
    async (
      targetSkillId: string,
      options?: { forceDeployedRefresh?: boolean },
    ) => {
      if (!runtimeCapabilities.skillPlatformIntegration) {
        setInstallStatus({});
        setInstallDetails({});
        return;
      }
      const details =
        typeof window.api.skill.getMdInstallStatusDetails === "function"
          ? await window.api.skill.getMdInstallStatusDetails(targetSkillId)
          : Object.fromEntries(
              Object.entries(
                await window.api.skill.getMdInstallStatus(targetSkillId),
              ).map(([platformId, installed]) => [
                platformId,
                { installed: Boolean(installed) },
              ]),
            );
      const status = Object.fromEntries(
        Object.entries(details).map(([platformId, installStatus]) => [
          platformId,
          installStatus.installed,
        ]),
      );
      setInstallDetails(details);
      setInstallStatus(status);
      // Keep the selection but drop platforms that became installed so a
      // selection only ever contains currently-uninstalled platforms.
      setSelectedPlatforms((previous) =>
        pruneInstalledPlatforms(previous, status),
      );
      await loadDeployedStatus(
        options?.forceDeployedRefresh ? { force: true } : undefined,
      );
    },
    [loadDeployedStatus, runtimeCapabilities.skillPlatformIntegration],
  );

  useEffect(() => {
    void loadPlatforms();
  }, [loadPlatforms]);

  const skillId = skill?.id ?? null;

  useEffect(() => {
    if (!skillId) {
      setInstallStatus({});
      setInstallDetails({});
      setSelectedPlatforms(new Set());
      return;
    }
    setSelectedPlatforms(new Set());
    void refreshInstallStatus(skillId);
  }, [refreshInstallStatus, skillId]);

  const availablePlatforms = useMemo(
    () =>
      sortSkillPlatformsByPreference(
        filterEnabledPlatforms(supportedPlatforms, { disabledPlatformIds }),
        skillPlatformOrder,
      ),
    [disabledPlatformIds, skillPlatformOrder, supportedPlatforms],
  );

  const uninstalledPlatforms = useMemo(
    () => availablePlatforms.filter((platform) => !installStatus[platform.id]),
    [availablePlatforms, installStatus],
  );

  const togglePlatformSelection = useCallback((platformId: string) => {
    setSelectedPlatforms((previous) => {
      const next = new Set(previous);
      if (next.has(platformId)) {
        next.delete(platformId);
      } else {
        next.add(platformId);
      }
      return next;
    });
  }, []);

  const selectAllPlatforms = useCallback(() => {
    setSelectedPlatforms(
      new Set(uninstalledPlatforms.map((platform) => platform.id)),
    );
  }, [uninstalledPlatforms]);

  const deselectAllPlatforms = useCallback(() => {
    setSelectedPlatforms(new Set());
  }, []);

  const batchInstall = useCallback(async (): Promise<BatchInstallResult> => {
    if (
      !runtimeCapabilities.skillPlatformIntegration ||
      !skill ||
      selectedPlatforms.size === 0
    ) {
      return { successCount: 0, totalCount: 0, failures: [], fallbacks: [], dirty: [] };
    }

    setIsBatchInstalling(true);
    const platformIds = Array.from(selectedPlatforms);
    setInstallProgress({ current: 0, total: platformIds.length });

    try {
      const skillMdContent = await window.api.skill.export(skill.id, "skillmd");
      let successCount = 0;
      const failures: BatchInstallFailure[] = [];
      const fallbacks: BatchInstallFallback[] = [];
      const dirty: BatchInstallDirtyTarget[] = [];

      for (let index = 0; index < platformIds.length; index++) {
        const platformId = platformIds[index];
        setInstallProgress({ current: index + 1, total: platformIds.length });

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
            dirty.push({ platformId, targetPath: dirtyTarget.targetPath });
            continue;
          }
          // Distribution gate: route review requests to the global dialog
          // and count the platform as pending-user-decision, not success.
          // 分发门禁：复核请求转全局对话框，该平台计为待用户决定而非成功。
          if (result?.reviewRequired) {
            useSkillDistributionReviewStore
              .getState()
              .setRequest({
                ...result.reviewRequired,
                mode: installMode,
              });
            failures.push({
              platformId,
              reason: t("skill.distributionReview.reviewRequired"),
            });
            continue;
          }
          if (
            installMode === "symlink" &&
            result &&
            isCopyFallback(result)
          ) {
            fallbacks.push({
              platformId,
              requestedMode: result.requestedMode,
              effectiveMode: result.effectiveMode,
              reason: result.fallbackReason,
            });
          }
          successCount++;
        } catch (error) {
          // Surface per-platform failures to the caller so the UI can show
          // the user exactly which platforms failed and why (#93). Still
          // log for diagnostics.
          const reason = error instanceof Error ? error.message : String(error);
          console.error(
            `Failed to install "${skill.name}" to ${platformId}:`,
            error,
          );
          failures.push({ platformId, reason });
        }
      }

      await refreshInstallStatus(skill.id, { forceDeployedRefresh: true });
      if (successCount > 0) {
        // List-level status effects key on this version; bump so install
        // badges refresh even though skill membership did not change.
        bumpSkillPlatformStatusVersion();
      }
      setSelectedPlatforms(new Set());
      return {
        successCount,
        totalCount: platformIds.length,
        failures,
        fallbacks,
        dirty,
      };
    } finally {
      setIsBatchInstalling(false);
      setInstallProgress(null);
    }
  }, [
    bumpSkillPlatformStatusVersion,
    installMode,
    refreshInstallStatus,
    runtimeCapabilities.skillPlatformIntegration,
    selectedPlatforms,
    skill,
  ]);

  const uninstallFromPlatform = useCallback(
    async (platformId: string) => {
      if (!runtimeCapabilities.skillPlatformIntegration || !skill) return;
      await window.api.skill.uninstallMd(skill.id, platformId);
      await refreshInstallStatus(skill.id, { forceDeployedRefresh: true });
      bumpSkillPlatformStatusVersion();
    },
    [
      bumpSkillPlatformStatusVersion,
      refreshInstallStatus,
      runtimeCapabilities.skillPlatformIntegration,
      skill,
    ],
  );

  return {
    availablePlatforms,
    detectedPlatformIds: detectedPlatforms,
    installProgress,
    installDetails,
    installStatus,
    isBatchInstalling,
    refreshInstallStatus,
    selectedPlatforms,
    togglePlatformSelection,
    selectAllPlatforms,
    deselectAllPlatforms,
    batchInstall,
    uninstallFromPlatform,
    uninstalledPlatforms,
  };
}
