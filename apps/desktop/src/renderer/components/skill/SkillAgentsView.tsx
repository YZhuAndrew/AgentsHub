import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BotIcon,
  BookOpenIcon,
  CheckCircle2Icon,
  DownloadIcon,
  FolderOpenIcon,
  Loader2Icon,
  RefreshCwIcon,
  SendIcon,
  SettingsIcon,
  TrashIcon,
} from "lucide-react";
import type {
  AgentScannedSkill,
  Skill,
  SkillInstallMode,
} from "@agentshub/shared/types";
import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import { useSettingsStore } from "../../stores/settings.store";
import { useSkillStore } from "../../stores/skill.store";
import { useUIStore } from "../../stores/ui.store";
import { filterDetectedPlatforms } from "../../services/platform-visibility";
import { getSkillScanStatus } from "../../services/skill-scan-status";
import { Checkbox } from "../ui/Checkbox";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { PlatformIcon } from "../ui/PlatformIcon";
import { useToast } from "../ui/Toast";
import { AgentSkillDetailPage } from "./AgentSkillDetailPage";
import { SkillLibraryImportModal } from "./SkillLibraryImportModal";
import {
  SkillScanFilterBar,
  type SkillScanListFilter,
} from "./SkillScanFilterBar";
import { SkillScanBatchBar } from "./SkillScanBatchBar";
import { buildProjectDetailSkill } from "./project-detail-adapter";
import { ScanFilteredEmptyState } from "./ScanFilteredEmptyState";
import { sortSkillPlatformsByPreference } from "./use-skill-platform";
import { useDeployDirtyOverwrite } from "./use-deploy-dirty-overwrite";
import { extractDeployDirtyTarget } from "../../services/skill-deploy-dirty-target";

const AGENT_SECTION_HEADER_CLASS =
  "h-[132px] border-b border-border app-wallpaper-panel-strong";

export function SkillAgentsView() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const skills = useSkillStore((state) => state.skills);
  const searchQuery = useSkillStore((state) => state.searchQuery);
  const setSearchQuery = useSkillStore((state) => state.setSearchQuery);
  const selectSkill = useSkillStore((state) => state.selectSkill);
  const setStoreView = useSkillStore((state) => state.setStoreView);
  const loadDeployedStatus = useSkillStore((state) => state.loadDeployedStatus);
  const agentScanState = useSkillStore((state) => state.agentScanState);
  const scanAgentPlatformSkills = useSkillStore(
    (state) => state.scanAgentPlatformSkills,
  );
  const importScannedSkills = useSkillStore(
    (state) => state.importScannedSkills,
  );
  const requestSettingsSection = useUIStore(
    (state) => state.requestSettingsSection,
  );
  const skillPlatformOrder =
    useSettingsStore((state) => state.skillPlatformOrder) ?? [];
  const disabledPlatformIds =
    useSettingsStore((state) => state.disabledPlatformIds) ?? [];

  const [platforms, setPlatforms] = useState<SkillPlatform[]>([]);
  const [detectedPlatforms, setDetectedPlatforms] = useState<string[]>([]);
  const [selectedPlatformId, setSelectedPlatformId] = useState<string | null>(
    null,
  );
  const [isLoadingPlatforms, setIsLoadingPlatforms] = useState(false);
  const [selectedSkillPath, setSelectedSkillPath] = useState<string | null>(
    null,
  );
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importingJob, setImportingJob] = useState<{
    skillId: string;
    mode: SkillInstallMode;
  } | null>(null);
  const [isImportingLibrarySkills, setIsImportingLibrarySkills] =
    useState(false);
  const [importingAgentSkillPath, setImportingAgentSkillPath] = useState<
    string | null
  >(null);
  const [pendingUninstall, setPendingUninstall] =
    useState<AgentScannedSkill | null>(null);
  const [isUninstalling, setIsUninstalling] = useState(false);
  const [agentSkillFilter, setAgentSkillFilter] =
    useState<SkillScanListFilter>("all");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [isBatchImporting, setIsBatchImporting] = useState(false);
  const [isBatchUninstalling, setIsBatchUninstalling] = useState(false);
  const [isBatchUninstallConfirmOpen, setIsBatchUninstallConfirmOpen] =
    useState(false);

  const visiblePlatforms = useMemo(
    () =>
      sortSkillPlatformsByPreference(
        filterDetectedPlatforms(
          platforms,
          detectedPlatforms,
          disabledPlatformIds,
        ),
        skillPlatformOrder,
      ),
    [detectedPlatforms, disabledPlatformIds, platforms, skillPlatformOrder],
  );

  const selectedPlatform = useMemo(
    () =>
      visiblePlatforms.find((platform) => platform.id === selectedPlatformId) ??
      null,
    [selectedPlatformId, visiblePlatforms],
  );
  const selectedAgentScanState = selectedPlatformId
    ? agentScanState[selectedPlatformId]
    : undefined;
  const scanResult = selectedAgentScanState?.result ?? null;
  const isScanning = Boolean(selectedAgentScanState?.isScanning);

  const agentSkillRows = useMemo(
    () =>
      (scanResult?.scannedSkills ?? []).map((skill) => {
        const status = getSkillScanStatus(skill, skills);
        return {
          skill,
          managedSkill: status.managedSkill,
          isExternalInstall: status.isExternalInstall,
        };
      }),
    [scanResult?.scannedSkills, skills],
  );

  const visibleAgentSkillRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return agentSkillRows.filter(
      ({ skill, managedSkill, isExternalInstall }) => {
        if (agentSkillFilter === "managed" && !managedSkill) {
          return false;
        }
        if (agentSkillFilter === "unmanaged" && managedSkill) {
          return false;
        }
        if (
          agentSkillFilter === "copy" &&
          (isExternalInstall || skill.installMode === "symlink")
        ) {
          return false;
        }
        if (
          agentSkillFilter === "symlink" &&
          (isExternalInstall || skill.installMode !== "symlink")
        ) {
          return false;
        }
        if (!query) {
          return true;
        }
        const haystack = [
          skill.name,
          skill.description,
          skill.author,
          skill.localPath,
          ...skill.tags,
        ]
          .join("\n")
          .toLowerCase();
        return haystack.includes(query);
      },
    );
  }, [agentSkillFilter, agentSkillRows, searchQuery]);

  const selectedAgentSkill = useMemo(
    () =>
      (scanResult?.scannedSkills ?? []).find(
        (skill) => skill.localPath === selectedSkillPath,
      ) ?? null,
    [scanResult?.scannedSkills, selectedSkillPath],
  );

  const selectedManagedSkill = useMemo(
    () =>
      selectedAgentSkill
        ? getSkillScanStatus(selectedAgentSkill, skills).managedSkill
        : null,
    [selectedAgentSkill, skills],
  );

  const selectedDetailSkill = useMemo(() => {
    if (!selectedAgentSkill || !selectedPlatform) {
      return null;
    }

    return buildProjectDetailSkill({
      scannedSkill: selectedAgentSkill,
      importedSkill: selectedManagedSkill,
      projectName: selectedPlatform.name,
      projectRootPath: scanResult?.skillsDir ?? "",
    });
  }, [
    scanResult?.skillsDir,
    selectedAgentSkill,
    selectedManagedSkill,
    selectedPlatform,
  ]);

  const platformStats = useMemo(() => {
    return agentSkillRows.reduce(
      (stats, { skill, managedSkill, isExternalInstall }) => {
        stats.total += 1;
        if (managedSkill) {
          stats.managed += 1;
        } else {
          stats.unmanaged += 1;
        }
        if (!isExternalInstall && skill.installMode === "symlink") {
          stats.symlink += 1;
        }
        if (!isExternalInstall && skill.installMode !== "symlink") {
          stats.copy += 1;
        }
        return stats;
      },
      {
        total: 0,
        managed: 0,
        unmanaged: 0,
        copy: 0,
        symlink: 0,
      },
    );
  }, [agentSkillRows]);

  const loadPlatforms = useCallback(
    async (options?: { toast?: boolean; scanSkills?: boolean }) => {
      setIsLoadingPlatforms(true);
      try {
        const [supported, detected] = await Promise.all([
          window.api.skill.getSupportedPlatforms(),
          window.api.skill.detectPlatforms(),
        ]);
        setPlatforms(supported);
        setDetectedPlatforms(detected);
        const nextVisiblePlatforms = sortSkillPlatformsByPreference(
          filterDetectedPlatforms(supported, detected, disabledPlatformIds),
          skillPlatformOrder,
        );
        setSelectedPlatformId((current) =>
          current &&
          nextVisiblePlatforms.some((platform) => platform.id === current)
            ? current
            : (nextVisiblePlatforms[0]?.id ?? null),
        );
        if (options?.toast) {
          showToast(
            t("skill.agentsRefreshComplete", {
              count: nextVisiblePlatforms.length,
              defaultValue: `Detected ${nextVisiblePlatforms.length} agents`,
            }),
            "success",
          );
        }
        if (options?.scanSkills) {
          const scanResults = await Promise.all(
            nextVisiblePlatforms.map(async (platform) => {
              try {
                await scanAgentPlatformSkills(platform.id);
                return { ok: true };
              } catch (error) {
                console.error(
                  `Failed to scan agent skills for ${platform.id}:`,
                  error,
                );
                return { ok: false };
              }
            }),
          );
          if (scanResults.some((result) => !result.ok)) {
            showToast(
              t("skill.agentScanFailed", "Failed to scan agent skills"),
              "error",
            );
          }
        }
        return nextVisiblePlatforms;
      } catch (error) {
        console.error("Failed to load skill agents:", error);
        showToast(
          t("skill.agentsLoadFailed", "Failed to load agents"),
          "error",
        );
        return [];
      } finally {
        setIsLoadingPlatforms(false);
      }
    },
    [
      disabledPlatformIds,
      scanAgentPlatformSkills,
      showToast,
      skillPlatformOrder,
      t,
    ],
  );

  const scanPlatform = useCallback(
    async (platformId: string | null, options?: { toast?: boolean }) => {
      if (!platformId) {
        return;
      }
      try {
        const result = await scanAgentPlatformSkills(platformId);
        setSelectedSkillPath((current) => {
          if (selectedPlatformId !== platformId) {
            return current;
          }
          if (
            current &&
            result.scannedSkills.some((skill) => skill.localPath === current)
          ) {
            return current;
          }
          return null;
        });
        if (options?.toast) {
          showToast(
            t("skill.agentScanComplete", {
              count: result.scannedSkills.length,
              defaultValue: `Scanned ${result.scannedSkills.length} skills`,
            }),
            "success",
          );
        }
      } catch (error) {
        console.error("Failed to scan agent skills:", error);
        showToast(
          t("skill.agentScanFailed", "Failed to scan agent skills"),
          "error",
        );
      }
    },
    [scanAgentPlatformSkills, selectedPlatformId, showToast, t],
  );

  const scanSelectedPlatform = useCallback(
    (options?: { toast?: boolean }) =>
      scanPlatform(selectedPlatformId, options),
    [scanPlatform, selectedPlatformId],
  );

  const handleSelectPlatform = useCallback(
    (platformId: string) => {
      setSelectedPlatformId(platformId);
      setSelectedSkillPath(null);
      setAgentSkillFilter("all");
      setSelectedPaths(new Set());
      const platformScanState = agentScanState[platformId];
      if (!platformScanState?.result && !platformScanState?.isScanning) {
        void scanPlatform(platformId);
      }
    },
    [agentScanState, scanPlatform],
  );

  useEffect(() => {
    void loadPlatforms();
  }, [loadPlatforms]);

  useEffect(() => {
    setSelectedSkillPath((current) => {
      if (
        current &&
        (scanResult?.scannedSkills ?? []).some(
          (skill) => skill.localPath === current,
        )
      ) {
        return current;
      }
      return null;
    });
    setSelectedPaths((current) => {
      if (current.size === 0) {
        return current;
      }
      const existing = new Set(
        (scanResult?.scannedSkills ?? []).map((skill) => skill.localPath),
      );
      const next = new Set(
        [...current].filter((path) => existing.has(path)),
      );
      return next.size === current.size ? current : next;
    });
  }, [scanResult?.scannedSkills]);

  const toggleSkillSelected = useCallback((localPath: string) => {
    setSelectedPaths((current) => {
      const next = new Set(current);
      if (next.has(localPath)) {
        next.delete(localPath);
      } else {
        next.add(localPath);
      }
      return next;
    });
  }, []);

  const { requestDirtyOverwrite, renderDirtyOverwriteDialog } =
    useDeployDirtyOverwrite();

  const handleSelectAllVisibleSkills = useCallback(() => {
    setSelectedPaths(
      new Set(visibleAgentSkillRows.map(({ skill }) => skill.localPath)),
    );
  }, [visibleAgentSkillRows]);

  const installLibrarySkill = async (
    skill: Skill,
    mode: SkillInstallMode,
  ): Promise<"installed" | "dirty-cancelled"> => {
    if (!selectedPlatformId) {
      return "dirty-cancelled";
    }
    setImportingJob({ skillId: skill.id, mode });
    try {
      const skillMdContent = await window.api.skill.export(skill.id, "skillmd");
      const install = (overwriteDirtyTarget: boolean) =>
        mode === "symlink"
          ? window.api.skill.installMdSymlink(
              skill.id,
              skillMdContent,
              selectedPlatformId,
              overwriteDirtyTarget ? { overwriteDirtyTarget } : undefined,
            )
          : window.api.skill.installMd(
              skill.id,
              skillMdContent,
              selectedPlatformId,
              overwriteDirtyTarget ? { overwriteDirtyTarget } : undefined,
            );
      const dirty = extractDeployDirtyTarget(await install(false));
      if (dirty) {
        const overwrite = await requestDirtyOverwrite(dirty, () =>
          install(true),
        );
        if (!overwrite) {
          return "dirty-cancelled";
        }
      }
      return "installed";
    } finally {
      setImportingJob(null);
    }
  };

  const handleInstallLibrarySkills = async (payload: {
    skillIds: string[];
    importMode: "copy" | "symlink";
  }) => {
    if (!selectedPlatformId) {
      return;
    }
    setIsImportingLibrarySkills(true);
    let installedCount = 0;
    let dirtySkippedCount = 0;
    try {
      for (const skillId of payload.skillIds) {
        const skill = skills.find((entry) => entry.id === skillId);
        if (!skill) {
          continue;
        }
        const outcome = await installLibrarySkill(skill, payload.importMode);
        if (outcome === "installed") {
          installedCount += 1;
        } else {
          dirtySkippedCount += 1;
        }
      }
      await scanSelectedPlatform();
      await loadDeployedStatus({ force: true });
      if (installedCount > 0) {
        showToast(
          t("skill.agentInstallSuccessCount", {
            count: installedCount,
            defaultValue: `Installed ${installedCount} skill(s) to agent`,
          }),
          "success",
        );
      }
      if (dirtySkippedCount > 0) {
        showToast(
          t("skill.installDirtySkippedCount", {
            count: dirtySkippedCount,
            defaultValue: `${dirtySkippedCount} skill(s) skipped: their deployed copies were modified outside AgentsHub`,
          }),
          "warning",
        );
      }
      setIsImportModalOpen(false);
    } catch (error) {
      console.error("Failed to install skill to agent:", error);
      showToast(
        t("skill.agentInstallFailed", "Failed to install skill to agent"),
        "error",
      );
    } finally {
      setImportingJob(null);
      setIsImportingLibrarySkills(false);
    }
  };

  const hydrateScannedSkillInstructions = async (
    scannedSkill: AgentScannedSkill,
  ): Promise<AgentScannedSkill> => {
    if (scannedSkill.instructions.trim()) {
      return scannedSkill;
    }
    try {
      const repoSkillMd =
        (await window.api.skill.readLocalFileByPath?.(
          scannedSkill.localPath,
          "SKILL.md",
        )) ?? null;
      return repoSkillMd?.content && repoSkillMd.content.trim().length > 0
        ? { ...scannedSkill, instructions: repoSkillMd.content }
        : scannedSkill;
    } catch {
      return scannedSkill;
    }
  };

  const handleImportAgentSkill = async (scannedSkill: AgentScannedSkill) => {
    setImportingAgentSkillPath(scannedSkill.localPath);
    try {
      const hydratedScannedSkill = await hydrateScannedSkillInstructions(
        scannedSkill,
      );
      const result = await importScannedSkills(
        [hydratedScannedSkill],
        undefined,
        "copy",
      );
      if (result.importedCount === 0) {
        throw new Error(
          result.failed[0]?.reason ||
            result.skipped[0]?.reason ||
            t("skill.importFailed", "Failed to import skills"),
        );
      }

      await loadDeployedStatus({ force: true });
      await scanSelectedPlatform();
      showToast(
        t("skill.projectImportSuccess", {
          mode: t("skill.copyMode", "Copy"),
          defaultValue: "Imported to My Skills ({{mode}})",
        }),
        "success",
      );
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : t("skill.importFailed", "Failed to import skills"),
        "error",
      );
    } finally {
      setImportingAgentSkillPath(null);
    }
  };

  const selectedUnmanagedRows = useMemo(
    () =>
      visibleAgentSkillRows.filter(
        ({ skill, managedSkill }) =>
          selectedPaths.has(skill.localPath) && !managedSkill,
      ),
    [selectedPaths, visibleAgentSkillRows],
  );

  const selectedUninstallableRows = useMemo(
    () =>
      visibleAgentSkillRows.filter(
        ({ skill }) =>
          selectedPaths.has(skill.localPath) && !skill.isPlatformBuiltin,
      ),
    [selectedPaths, visibleAgentSkillRows],
  );

  const handleBatchImport = async () => {
    if (!selectedPlatformId || selectedUnmanagedRows.length === 0) {
      return;
    }
    setIsBatchImporting(true);
    try {
      const hydratedSkills = await Promise.all(
        selectedUnmanagedRows.map(({ skill }) =>
          hydrateScannedSkillInstructions(skill),
        ),
      );
      const result = await importScannedSkills(
        hydratedSkills,
        undefined,
        "copy",
      );
      if (result.importedCount === 0) {
        throw new Error(
          result.failed[0]?.reason ||
            result.skipped[0]?.reason ||
            t("skill.importFailed", "Failed to import skills"),
        );
      }
      setSelectedPaths(new Set());
      await scanSelectedPlatform();
      await loadDeployedStatus({ force: true });
      const notImportedCount = result.failed.length + result.skipped.length;
      if (notImportedCount > 0) {
        showToast(
          t("skill.scanBatchPartialFailure", {
            succeeded: result.importedCount,
            failed: notImportedCount,
            defaultValue: `${result.importedCount} succeeded, ${notImportedCount} failed`,
          }),
          "warning",
        );
      } else {
        showToast(
          t("skill.scanBatchImportSuccess", {
            count: result.importedCount,
            defaultValue: `Imported ${result.importedCount} skill(s) to My Skills`,
          }),
          "success",
        );
      }
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : t("skill.importFailed", "Failed to import skills"),
        "error",
      );
    } finally {
      setIsBatchImporting(false);
    }
  };

  const handleConfirmBatchUninstall = async () => {
    if (!selectedPlatformId || selectedUninstallableRows.length === 0) {
      setIsBatchUninstallConfirmOpen(false);
      return;
    }
    setIsBatchUninstalling(true);
    let succeeded = 0;
    let failed = 0;
    try {
      for (const { skill } of selectedUninstallableRows) {
        try {
          await window.api.skill.uninstallPlatformSkill(
            selectedPlatformId,
            skill.platformSkillPath,
          );
          succeeded += 1;
        } catch (error) {
          console.error(
            `Failed to remove agent skill at ${skill.platformSkillPath}:`,
            error,
          );
          failed += 1;
        }
      }
      if (succeeded > 0) {
        setSelectedPaths(new Set());
        await scanSelectedPlatform();
        await loadDeployedStatus({ force: true });
      }
      if (failed > 0) {
        showToast(
          t("skill.scanBatchPartialFailure", {
            succeeded,
            failed,
            defaultValue: `${succeeded} succeeded, ${failed} failed`,
          }),
          "warning",
        );
      } else {
        showToast(
          t("skill.scanBatchUninstallSuccess", {
            count: succeeded,
            defaultValue: `Uninstalled ${succeeded} skill(s) from agent`,
          }),
          "success",
        );
      }
    } finally {
      setIsBatchUninstalling(false);
      setIsBatchUninstallConfirmOpen(false);
    }
  };

  const handleConfirmUninstall = async () => {
    if (!selectedPlatformId || !pendingUninstall) {
      return;
    }
    if (pendingUninstall.isPlatformBuiltin) {
      showToast(
        t(
          "skill.platformBuiltinCannotUninstall",
          "Built-in skills cannot be removed from this agent.",
        ),
        "warning",
      );
      setPendingUninstall(null);
      return;
    }
    setIsUninstalling(true);
    try {
      await window.api.skill.uninstallPlatformSkill(
        selectedPlatformId,
        pendingUninstall.platformSkillPath,
      );
      setPendingUninstall(null);
      if (selectedSkillPath === pendingUninstall.localPath) {
        setSelectedSkillPath(null);
      }
      setSelectedPaths((current) => {
        if (!current.has(pendingUninstall.localPath)) {
          return current;
        }
        const next = new Set(current);
        next.delete(pendingUninstall.localPath);
        return next;
      });
      await scanSelectedPlatform();
      await loadDeployedStatus({ force: true });
      showToast(
        t("skill.agentUninstallSuccess", "Skill removed from agent"),
        "success",
      );
    } catch (error) {
      console.error("Failed to remove agent skill:", error);
      showToast(
        t("skill.agentUninstallFailed", "Failed to remove skill from agent"),
        "error",
      );
    } finally {
      setIsUninstalling(false);
    }
  };

  const openManagedSkill = () => {
    if (!selectedManagedSkill) {
      return;
    }
    setStoreView("my-skills");
    selectSkill(selectedManagedSkill.id);
  };

  const openManagedSkillFromCard = (managedSkill: Skill) => {
    setStoreView("my-skills");
    selectSkill(managedSkill.id);
  };

  return (
    <>
      {selectedAgentSkill && selectedDetailSkill && selectedPlatform ? (
        <AgentSkillDetailPage
          detailSkill={selectedDetailSkill}
          isImporting={importingAgentSkillPath === selectedAgentSkill.localPath}
          isUninstalling={isUninstalling}
          managedSkill={selectedManagedSkill}
          platformId={selectedPlatform.id}
          platformName={selectedPlatform.name}
          scannedSkill={selectedAgentSkill}
          onBack={() => setSelectedSkillPath(null)}
          onImport={() => handleImportAgentSkill(selectedAgentSkill)}
          onOpenManagedSkill={openManagedSkill}
          onUninstall={() => setPendingUninstall(selectedAgentSkill)}
        />
      ) : (
        <div className="flex h-full min-h-0 overflow-hidden">
          <div className="flex min-h-0 w-80 shrink-0 flex-col border-r border-border app-wallpaper-panel-strong">
            <div
              data-testid="agent-sidebar-header"
              className={`${AGENT_SECTION_HEADER_CLASS} shrink-0`}
            >
              <div className="flex h-full items-start justify-between gap-4 px-4 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-foreground">
                      {t("nav.agentSkills", "Agent Skills")}
                    </h2>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {t(
                        "skill.agentsSidebarHint",
                        "Browse each agent's Skill directory and manage copy or symlink installs.",
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    data-testid="agent-manage-settings-button"
                    onClick={() => requestSettingsSection("skill")}
                    aria-label={t("skill.manageAgents", "Manage Agents")}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border app-wallpaper-surface text-muted-foreground transition-colors hover:text-primary disabled:opacity-60"
                    title={t("skill.manageAgents", "Manage Agents")}
                  >
                    <SettingsIcon aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void loadPlatforms({ toast: true, scanSkills: true })
                    }
                    disabled={isLoadingPlatforms}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border app-wallpaper-surface text-muted-foreground transition-colors hover:text-primary disabled:opacity-60"
                    title={t("common.refresh", "Refresh")}
                  >
                    <RefreshCwIcon
                      aria-hidden="true"
                      className={`h-4 w-4 ${isLoadingPlatforms ? "animate-spin" : ""}`}
                    />
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {visiblePlatforms.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  <BotIcon className="mx-auto mb-3 h-10 w-10 opacity-30" />
                  <div className="font-medium text-foreground">
                    {t("skill.noAgents", "No agents detected")}
                  </div>
                </div>
              ) : (
                visiblePlatforms.map((platform) => {
                  const isActive = platform.id === selectedPlatformId;
                  const platformScanState = agentScanState[platform.id];
                  const skillCount =
                    platformScanState?.result?.scannedSkills.length ?? 0;
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      onClick={() => handleSelectPlatform(platform.id)}
                      className={`w-full rounded-2xl border px-3 py-3 text-left transition-colors ${
                        isActive
                          ? "border-primary/40 bg-primary/10"
                          : "border-border bg-background/60 hover:bg-muted"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          data-testid="agent-platform-icon-shell"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground"
                        >
                          <PlatformIcon
                            aria-hidden="true"
                            platformId={platform.id}
                            size={20}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-foreground">
                            {platform.name}
                          </div>
                          <div className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                            {platform.skillsRelativePath}
                          </div>
                        </div>
                        {platformScanState?.isScanning ? (
                          <Loader2Icon
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 animate-spin text-primary"
                          />
                        ) : (
                          <span className="ml-2 shrink-0 rounded-full border border-border bg-background/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {t("skill.agentStatsTotal", {
                              count: skillCount,
                              defaultValue: `${skillCount} skills`,
                            })}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div
            key={selectedPlatformId ?? "no-agent"}
            data-testid="agent-detail-shell"
            data-agent-id={selectedPlatformId ?? ""}
            className="flex min-w-0 flex-1 flex-col app-wallpaper-section animate-in fade-in slide-in-from-right-3 duration-smooth"
          >
            <div
              data-testid="agent-detail-header"
              className={`${AGENT_SECTION_HEADER_CLASS} shrink-0`}
            >
              <div className="flex h-full flex-col gap-4 px-4 py-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-lg font-semibold text-foreground">
                      {selectedPlatform?.name ??
                        t("nav.agentSkills", "Agent Skills")}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {scanResult?.skillsDir ??
                        t(
                          "skill.agentSkillsDirPending",
                          "Select an agent to scan",
                        )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void scanSelectedPlatform({ toast: true })}
                    disabled={isScanning || !selectedPlatformId}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border app-wallpaper-surface text-muted-foreground transition-colors hover:text-primary disabled:opacity-60"
                    title={t("common.refresh", "Refresh")}
                  >
                    <RefreshCwIcon
                      aria-hidden="true"
                      className={`h-4 w-4 ${isScanning ? "animate-spin" : ""}`}
                    />
                  </button>
                </div>
                <SkillScanFilterBar
                  stats={platformStats}
                  value={agentSkillFilter}
                  onChange={setAgentSkillFilter}
                  testIdPrefix="agent-skill-filter"
                  t={t}
                />
              </div>
            </div>

            <div
              data-testid="agent-skills-list"
              className="min-h-0 flex-1 space-y-2 overflow-y-auto p-5"
            >
              <SkillScanBatchBar
                selectedCount={selectedPaths.size}
                visibleCount={visibleAgentSkillRows.length}
                busy={isBatchImporting || isBatchUninstalling}
                onSelectAll={handleSelectAllVisibleSkills}
                onClearSelection={() => setSelectedPaths(new Set())}
                t={t}
                actions={[
                  {
                    id: "import",
                    label: t(
                      "skill.scanBatchImportToLibrary",
                      "Import to My Skills",
                    ),
                    onClick: () => void handleBatchImport(),
                    disabled: selectedUnmanagedRows.length === 0,
                    variant: "primary",
                  },
                  {
                    id: "uninstall",
                    label: t(
                      "skill.scanBatchUninstallFromAgent",
                      "Uninstall from agent",
                    ),
                    onClick: () => setIsBatchUninstallConfirmOpen(true),
                    disabled: selectedUninstallableRows.length === 0,
                    variant: "destructive",
                  },
                ]}
              />
              {isScanning ? (
                <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
                  <Loader2Icon className="mr-2 h-4 w-4 animate-spin" />
                  {t("skill.scanning", "Scanning...")}
                </div>
              ) : agentSkillRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  <FolderOpenIcon className="mx-auto mb-3 h-10 w-10 opacity-30" />
                  <div className="font-medium text-foreground">
                    {t("skill.noAgentSkills", "No skills in this agent")}
                  </div>
                </div>
              ) : visibleAgentSkillRows.length === 0 ? (
                <ScanFilteredEmptyState
                  className="rounded-2xl"
                  onClearFilters={() => {
                    setAgentSkillFilter("all");
                    setSearchQuery("");
                  }}
                />
              ) : (
                visibleAgentSkillRows.map(
                  ({ skill, managedSkill, isExternalInstall }) => {
                    return (
                      <article
                        key={skill.localPath}
                        data-testid="agent-skill-card"
                        className="group rounded-2xl border border-border app-wallpaper-surface transition-colors hover:border-primary/30 hover:bg-accent/30"
                      >
                        <div className="grid min-h-[124px] grid-cols-[auto_minmax(0,1fr)_12rem] items-stretch gap-4 px-4 py-4 max-[760px]:grid-cols-1 max-[760px]:items-start">
                          <div className="flex items-start pt-1">
                            <Checkbox
                              checked={selectedPaths.has(skill.localPath)}
                              onChange={() => toggleSkillSelected(skill.localPath)}
                              ariaLabel={`${t("skill.scanBatchSelect", "Select skill")}: ${skill.name}`}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSkillPath(skill.localPath);
                            }}
                            className="min-w-0 self-stretch text-left"
                          >
                            <div className="flex min-w-0 items-start gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-semibold text-primary">
                                {skill.name.trim().charAt(0).toUpperCase() ||
                                  "?"}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                  <div className="truncate text-base font-semibold text-foreground">
                                    {skill.name}
                                  </div>
                                  {managedSkill ? (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-300">
                                      <CheckCircle2Icon
                                        aria-hidden="true"
                                        className="h-3 w-3"
                                      />
                                      {t("skill.inMySkills", "In My Skills")}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-1.5 line-clamp-2 min-h-10 text-sm leading-5 text-muted-foreground">
                                  {skill.description ||
                                    skill.author ||
                                    skill.localPath}
                                </div>
                                <div className="mt-2 truncate font-mono text-[11px] text-muted-foreground">
                                  {skill.localPath}
                                </div>
                                {skill.installMode === "symlink" &&
                                skill.symlinkTargetPath ? (
                                  <div
                                    data-testid="agent-skill-symlink-target"
                                    className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
                                    title={skill.symlinkTargetPath}
                                  >
                                    <span className="text-primary/70">↳</span>{" "}
                                    {t(
                                      "skill.symlinkTargetLabel",
                                      "Links to",
                                    )}
                                    : {skill.symlinkTargetPath}
                                  </div>
                                ) : null}
                                <div className="mt-3 flex flex-wrap gap-1.5">
                                  {isExternalInstall ? (
                                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                      {t(
                                        "skill.externalInstall",
                                        "External install",
                                      )}
                                    </span>
                                  ) : (
                                    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                                      {skill.installMode === "symlink"
                                        ? t(
                                            "skill.installModeSymlink",
                                            "Symlink install",
                                          )
                                        : t(
                                            "skill.installModeCopy",
                                            "Copy install",
                                          )}
                                    </span>
                                  )}
                                  {skill.isPlatformBuiltin ? (
                                    <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                                      {t("skill.platformBuiltin", "Built-in")}
                                    </span>
                                  ) : null}
                                  {(skill.tags ?? []).slice(0, 3).map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </button>

                          <div
                            data-testid="agent-skill-actions"
                            className="flex w-full shrink-0 items-end justify-end gap-2 self-end justify-self-end max-[760px]:justify-start"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                void window.electron?.openPath?.(
                                  skill.localPath,
                                )
                              }
                              aria-label={t(
                                "skill.openSkillFolder",
                                "Open Folder",
                              )}
                              title={t("skill.openSkillFolder", "Open Folder")}
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                              <FolderOpenIcon
                                aria-hidden="true"
                                className="h-4 w-4"
                              />
                            </button>
                            {managedSkill ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openManagedSkillFromCard(managedSkill)
                                }
                                aria-label={t(
                                  "skill.openInMySkills",
                                  "Open in My Skills",
                                )}
                                title={t(
                                  "skill.openInMySkills",
                                  "Open in My Skills",
                                )}
                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                              >
                                <BookOpenIcon
                                  aria-hidden="true"
                                  className="h-4 w-4"
                                />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleImportAgentSkill(skill)
                                }
                                disabled={
                                  importingAgentSkillPath === skill.localPath
                                }
                                aria-label={t(
                                  "skill.addToLibrary",
                                  "Import to My Skills",
                                )}
                                title={t(
                                  "skill.addToLibrary",
                                  "Import to My Skills",
                                )}
                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
                              >
                                {importingAgentSkillPath === skill.localPath ? (
                                  <Loader2Icon
                                    aria-hidden="true"
                                    className="h-4 w-4 animate-spin"
                                  />
                                ) : (
                                  <DownloadIcon
                                    aria-hidden="true"
                                    className="h-4 w-4"
                                  />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setPendingUninstall(skill)}
                              disabled={skill.isPlatformBuiltin}
                              aria-label={t(
                                "skill.uninstallFromAgent",
                                "Uninstall from agent",
                              )}
                              title={
                                skill.isPlatformBuiltin
                                  ? t(
                                      "skill.platformBuiltinCannotUninstall",
                                      "Built-in skills cannot be removed from this agent.",
                                    )
                                  : `${t("skill.uninstallFromAgent", "Uninstall from agent")}: ${skill.name}`
                              }
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/5 text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <TrashIcon
                                aria-hidden="true"
                                className="h-4 w-4"
                              />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  },
                )
              )}
            </div>

            <div className="border-t border-border p-3">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                disabled={!selectedPlatformId || skills.length === 0}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                <SendIcon aria-hidden="true" className="h-4 w-4" />
                {t("skill.installMySkillToAgent", "Install My Skill")}
              </button>
            </div>
          </div>
        </div>
      )}

      <SkillLibraryImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onConfirm={({ skillIds, importMode }) =>
          handleInstallLibrarySkills({ skillIds, importMode })
        }
        isDeploying={isImportingLibrarySkills || Boolean(importingJob)}
        scannedSkills={scanResult?.scannedSkills ?? []}
        skills={skills}
        fixedTargetDirs={scanResult?.skillsDir ? [scanResult.skillsDir] : []}
        showTargetSettings={false}
        title={t("skill.installMySkillToAgent", "Install My Skill")}
        description={t(
          "skill.installMySkillToAgentHint",
          "Select one or more skills from My Skills and install them into the selected agent's skill folder.",
        )}
        selectHint={t(
          "skill.selectSkillsToAgentHint",
          "Choose one or more skills to install into this agent.",
        )}
        confirmLabel={(count) =>
          t("skill.importSelectedToAgent", {
            count,
            defaultValue: `Install ${count} selected skill(s)`,
          })
        }
      />

      <ConfirmDialog
        isOpen={isBatchUninstallConfirmOpen}
        onClose={() => setIsBatchUninstallConfirmOpen(false)}
        onConfirm={() => void handleConfirmBatchUninstall()}
        title={t("skill.scanBatchUninstallConfirmTitle", "Uninstall selected skills")}
        message={t(
          "skill.scanBatchUninstallConfirmMessage",
          {
            count: selectedUninstallableRows.length,
            defaultValue: `Remove ${selectedUninstallableRows.length} selected skill(s) from this agent? Symlink installs only remove the links.`,
          },
        )}
        confirmText={t("common.uninstall", "Uninstall")}
        cancelText={t("common.cancel", "Cancel")}
        variant="destructive"
        isLoading={isBatchUninstalling}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingUninstall)}
        onClose={() => setPendingUninstall(null)}
        onConfirm={() => void handleConfirmUninstall()}
        title={t("skill.uninstallFromAgent", "Uninstall from agent")}
        message={t(
          "skill.uninstallFromAgentConfirm",
          "Remove this skill folder from the selected agent? Symlink installs only remove the link.",
        )}
        confirmText={t("common.uninstall", "Uninstall")}
        cancelText={t("common.cancel", "Cancel")}
        variant="destructive"
        isLoading={isUninstalling}
      />
      {renderDirtyOverwriteDialog()}
    </>
  );
}
