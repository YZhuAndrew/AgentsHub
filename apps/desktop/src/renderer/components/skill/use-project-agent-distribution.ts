import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ScannedSkill, Skill } from "@agentshub/shared/types";
import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import { useSkillStore } from "../../stores/skill.store";
import { useSettingsStore } from "../../stores/settings.store";
import { filterEnabledPlatforms } from "../../services/platform-visibility";
import { hydrateScannedSkillInstructions } from "../../services/hydrate-scanned-skill";
import { extractDeployDirtyTarget } from "../../services/skill-deploy-dirty-target";
import {
  isCopyFallback,
  sortSkillPlatformsByPreference,
} from "./use-skill-platform";
import { useDeployDirtyOverwrite } from "./use-deploy-dirty-overwrite";
import { useToast } from "../ui/Toast";

export interface ProjectSkillDistributionRow {
  scannedSkill: ScannedSkill;
  importedSkill: Skill | null;
}

function buildDeployBusyKey(skillId: string, platformId: string): string {
  return `${skillId}:${platformId}`;
}

/**
 * Orchestrates the Agent dimension of the project skill list: resolving the
 * platform picker list, per-icon deploy/undeploy toggles for managed skills,
 * the import-first confirmation for unmanaged skills, and the batch
 * import-then-distribute handoff to SkillBatchDeployDialog.
 */
export function useProjectAgentDistribution() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const importScannedSkills = useSkillStore(
    (state) => state.importScannedSkills,
  );
  const loadDeployedStatus = useSkillStore((state) => state.loadDeployedStatus);
  const bumpSkillPlatformStatusVersion = useSkillStore(
    (state) => state.bumpSkillPlatformStatusVersion,
  );
  const skillPlatformOrder =
    useSettingsStore((state) => state.skillPlatformOrder) ?? [];
  const disabledPlatformIds =
    useSettingsStore((state) => state.disabledPlatformIds) ?? [];
  const skillInstallMethod = useSettingsStore(
    (state) => state.skillInstallMethod,
  );

  const [availablePlatforms, setAvailablePlatforms] = useState<
    SkillPlatform[]
  >([]);
  const [quickInstallSkill, setQuickInstallSkill] = useState<Skill | null>(
    null,
  );
  const [pendingImportSkill, setPendingImportSkill] =
    useState<ScannedSkill | null>(null);
  const [pendingImportPlatformId, setPendingImportPlatformId] = useState<
    string | null
  >(null);
  const [isImportingForDistribute, setIsImportingForDistribute] =
    useState(false);
  const [batchDeploySkills, setBatchDeploySkills] = useState<Skill[] | null>(
    null,
  );
  const [isBatchDistributing, setIsBatchDistributing] = useState(false);
  const [busyDeployKeys, setBusyDeployKeys] = useState<Set<string>>(
    new Set(),
  );

  const { requestDirtyOverwrite, renderDirtyOverwriteDialog } =
    useDeployDirtyOverwrite();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const platforms = await window.api.skill.getSupportedPlatforms();
        if (cancelled) {
          return;
        }
        setAvailablePlatforms(
          sortSkillPlatformsByPreference(
            filterEnabledPlatforms(platforms, { disabledPlatformIds }),
            skillPlatformOrder,
          ),
        );
      } catch (error) {
        console.error("Failed to load skill distribution platforms:", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [disabledPlatformIds, skillPlatformOrder]);

  const cancelImportAndDistribute = useCallback(() => {
    if (isImportingForDistribute) {
      return;
    }
    setPendingImportSkill(null);
    setPendingImportPlatformId(null);
  }, [isImportingForDistribute]);

  /**
   * Install or uninstall one managed skill on one platform. Dirty targets
   * are never overwritten silently: the confirm dialog routes through
   * `requestDirtyOverwrite`, so the user keeps control of modified copies.
   */
  const togglePlatformDeploy = useCallback(
    async (
      skill: Skill,
      platformId: string,
      nextDeployed: boolean,
    ): Promise<void> => {
      const busyKey = buildDeployBusyKey(skill.id, platformId);
      if (busyDeployKeys.has(busyKey)) {
        return;
      }
      setBusyDeployKeys((current) => {
        const next = new Set(current);
        next.add(busyKey);
        return next;
      });
      try {
        if (nextDeployed) {
          const skillMdContent = await window.api.skill.export(
            skill.id,
            "skillmd",
          );
          const install = (overwriteDirtyTarget: boolean) =>
            skillInstallMethod === "symlink"
              ? window.api.skill.installMdSymlink(
                  skill.id,
                  skillMdContent,
                  platformId,
                  overwriteDirtyTarget ? { overwriteDirtyTarget } : undefined,
                )
              : window.api.skill.installMd(
                  skill.id,
                  skillMdContent,
                  platformId,
                  overwriteDirtyTarget ? { overwriteDirtyTarget } : undefined,
                );
          const result = await install(false);
          const dirtyTarget = extractDeployDirtyTarget(result);
          if (dirtyTarget) {
            const overwrite = await requestDirtyOverwrite(
              dirtyTarget,
              () => install(true),
            );
            if (!overwrite) {
              return;
            }
          } else if (isCopyFallback(result)) {
            showToast(
              t("skill.projectAgentInstallFallback", {
                reason: result.fallbackReason,
                defaultValue: "Symlink is not supported; installed as copy.",
              }),
              "warning",
            );
          }
        } else {
          await window.api.skill.uninstallMd(skill.id, platformId);
        }
        await loadDeployedStatus({ force: true });
        bumpSkillPlatformStatusVersion();
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        showToast(
          t("skill.projectAgentToggleFailed", {
            reason,
            defaultValue: "Failed to update agent distribution: {{reason}}",
          }),
          "error",
        );
      } finally {
        setBusyDeployKeys((current) => {
          const next = new Set(current);
          next.delete(busyKey);
          return next;
        });
      }
    },
    [
      bumpSkillPlatformStatusVersion,
      busyDeployKeys,
      loadDeployedStatus,
      requestDirtyOverwrite,
      showToast,
      skillInstallMethod,
      t,
    ],
  );

  const requestSingleDistribute = useCallback(
    (row: ProjectSkillDistributionRow, platformId?: string) => {
      if (row.importedSkill) {
        if (platformId) {
          void togglePlatformDeploy(row.importedSkill, platformId, true);
          return;
        }
        setQuickInstallSkill(row.importedSkill);
        return;
      }
      setPendingImportSkill(row.scannedSkill);
      setPendingImportPlatformId(platformId ?? null);
    },
    [togglePlatformDeploy],
  );

  const confirmImportAndDistribute = useCallback(async () => {
    const scannedSkill = pendingImportSkill;
    if (!scannedSkill || isImportingForDistribute) {
      return;
    }
    setIsImportingForDistribute(true);
    try {
      const hydratedSkill = await hydrateScannedSkillInstructions(scannedSkill);
      const result = await importScannedSkills(
        [hydratedSkill],
        undefined,
        "copy",
      );
      const importedSkill = result.importedSkills[0] ?? null;
      if (!importedSkill) {
        throw new Error(
          result.failed[0]?.reason ||
            result.skipped[0]?.reason ||
            t("skill.importFailed", "Failed to import skills"),
        );
      }
      setPendingImportSkill(null);
      const targetPlatformId = pendingImportPlatformId;
      setPendingImportPlatformId(null);
      if (targetPlatformId) {
        await togglePlatformDeploy(importedSkill, targetPlatformId, true);
      } else {
        setQuickInstallSkill(importedSkill);
      }
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : t("skill.importFailed", "Failed to import skills"),
        "error",
      );
    } finally {
      setIsImportingForDistribute(false);
    }
  }, [
    importScannedSkills,
    isImportingForDistribute,
    pendingImportPlatformId,
    pendingImportSkill,
    showToast,
    t,
    togglePlatformDeploy,
  ]);

  const requestBatchDistribute = useCallback(
    async (rows: ProjectSkillDistributionRow[]): Promise<boolean> => {
      if (rows.length === 0 || isBatchDistributing) {
        return false;
      }
      setIsBatchDistributing(true);
      try {
        const managedSkills = rows.flatMap((row) =>
          row.importedSkill ? [row.importedSkill] : [],
        );
        const unmanagedRows = rows.filter((row) => !row.importedSkill);
        let importedSkills: Skill[] = [];
        if (unmanagedRows.length > 0) {
          const hydratedSkills = await Promise.all(
            unmanagedRows.map((row) =>
              hydrateScannedSkillInstructions(row.scannedSkill),
            ),
          );
          const result = await importScannedSkills(
            hydratedSkills,
            undefined,
            "copy",
          );
          importedSkills = result.importedSkills;
          const notImportedCount = result.failed.length + result.skipped.length;
          if (importedSkills.length === 0) {
            showToast(
              t("skill.projectBatchDistributeNothingImported", {
                reason:
                  result.failed[0]?.reason || result.skipped[0]?.reason || "-",
                defaultValue:
                  "No selected skill could be imported for distribution.",
              }),
              "error",
            );
            return false;
          }
          if (notImportedCount > 0) {
            showToast(
              t("skill.projectBatchDistributeImportPartial", {
                imported: importedSkills.length,
                failed: notImportedCount,
                defaultValue: `${importedSkills.length} imported, ${notImportedCount} skipped`,
              }),
              "warning",
            );
          }
          await loadDeployedStatus({ force: true });
        }
        setBatchDeploySkills([...managedSkills, ...importedSkills]);
        return true;
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : t("skill.importFailed", "Failed to import skills"),
          "error",
        );
        return false;
      } finally {
        setIsBatchDistributing(false);
      }
    },
    [
      importScannedSkills,
      isBatchDistributing,
      loadDeployedStatus,
      showToast,
      t,
    ],
  );

  const closeBatchDeploy = useCallback(() => {
    setBatchDeploySkills(null);
  }, []);

  const availablePlatformIds = useMemo(
    () => availablePlatforms.map((platform) => platform.id),
    [availablePlatforms],
  );

  return {
    availablePlatformIds,
    availablePlatforms,
    batchDeploySkills,
    busyDeployKeys,
    closeBatchDeploy,
    confirmImportAndDistribute,
    cancelImportAndDistribute,
    isBatchDistributing,
    isImportingForDistribute,
    pendingImportSkill,
    quickInstallSkill,
    renderDirtyOverwriteDialog,
    requestBatchDistribute,
    requestSingleDistribute,
    setQuickInstallSkill,
    togglePlatformDeploy,
  };
}
