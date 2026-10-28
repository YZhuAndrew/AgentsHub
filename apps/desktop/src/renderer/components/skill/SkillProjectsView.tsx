import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpenIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  Loader2Icon,
  RefreshCwIcon,
  DownloadIcon,
  SendIcon,
  PencilIcon,
  TrashIcon,
  PlusIcon,
  SearchIcon,
  FolderIcon,
  CheckCircle2Icon,
} from "lucide-react";

import type {
  ScannedSkill,
  Skill,
  SkillProject,
} from "@agentshub/shared/types";
import { useSettingsStore } from "../../stores/settings.store";
import { useSkillStore } from "../../stores/skill.store";
import { useToast } from "../ui/Toast";
import { Modal } from "../ui/Modal";
import { Checkbox } from "../ui/Checkbox";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Input } from "../ui/Input";
import { SkillQuickInstall } from "./SkillQuickInstall";
import { filterVisibleScannedSkills } from "../../services/skill-filter";
import { inferScannedSkillDisplayPath } from "../../services/skill-path-display";
import { SkillFullDetailPage } from "./SkillFullDetailPage";
import { buildProjectDetailSkill } from "./project-detail-adapter";
import { SkillLibraryImportModal } from "./SkillLibraryImportModal";
import { ProjectFormModal } from "./SkillProjectFormModal";
import {
  SkillScanFilterBar,
  type SkillScanListFilter,
} from "./SkillScanFilterBar";
import { SkillScanBatchBar } from "./SkillScanBatchBar";
import {
  getDeployableProjectTargetDirs,
  getProjectTargetDirsRequiringDeployment,
  normalizeProjectPathForComparison,
} from "../../services/project-skill-targets";
import {
  buildSkillLibraryIdentityLookup,
  isExternalScannedSkillInstall,
  matchScannedSkillWithLookup,
} from "../../services/skill-scan-status";
import {
  matchesProjectAgentFilter,
  resolveDeployedPlatformIds,
  type ProjectSkillAgentFilter,
} from "../../services/project-skill-agent-presence";
import { ProjectSkillAgentToggleRow } from "./ProjectSkillAgentToggleRow";
import { ScanFilteredEmptyState } from "./ScanFilteredEmptyState";
import { useProjectAgentDistribution } from "./use-project-agent-distribution";
import { LazySkillBatchDeployDialog } from "./SkillSmartViews";

const OPEN_CREATE_SKILL_PROJECT_MODAL_EVENT = "open-create-skill-project-modal";
const PROJECT_SECTION_HEADER_CLASS =
  "h-[132px] border-b border-border app-wallpaper-panel-strong";

function getProjectInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
}

function getDefaultProjectDeployTargets(rootPath: string): string[] {
  const normalizedRoot = rootPath.replace(/[\\/]+$/, "");
  if (!normalizedRoot) {
    return [];
  }
  return [`${normalizedRoot}/.agents/skills`];
}

function getProjectDeployTargets(project: SkillProject): string[] {
  const configured = Array.isArray(project.deployTargets)
    ? project.deployTargets.filter(
        (entry) => typeof entry === "string" && entry.trim().length > 0,
      )
    : [];
  return Array.from(
    new Set(
      configured.length > 0
        ? configured
        : getDefaultProjectDeployTargets(project.rootPath),
    ),
  );
}

function getTargetSummary(
  targetDirs: string[],
  projectRootPath: string,
): string {
  const normalizedRoot = projectRootPath
    .replace(/\\/g, "/")
    .replace(/\/+$/, "");
  const labels = Array.from(
    new Set(
      targetDirs.map((targetDir) => {
        const normalizedTarget = targetDir
          .replace(/\\/g, "/")
          .replace(/\/+$/, "");
        if (
          normalizedRoot &&
          normalizedTarget.startsWith(`${normalizedRoot}/`)
        ) {
          return normalizedTarget.slice(normalizedRoot.length + 1);
        }
        return normalizedTarget;
      }),
    ),
  );

  return labels.join(", ");
}

export function SkillProjectsView() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const skills = useSkillStore((state) => state.skills);
  const searchQuery = useSkillStore((state) => state.searchQuery);
  const setSearchQuery = useSkillStore((state) => state.setSearchQuery);
  const scanProjectSkills = useSkillStore((state) => state.scanProjectSkills);
  const projectScanState = useSkillStore((state) => state.projectScanState);
  const selectedProjectId = useSkillStore((state) => state.selectedProjectId);
  const selectProject = useSkillStore((state) => state.selectProject);
  const selectSkill = useSkillStore((state) => state.selectSkill);
  const importScannedSkills = useSkillStore(
    (state) => state.importScannedSkills,
  );
  const loadDeployedStatus = useSkillStore((state) => state.loadDeployedStatus);
  const setStoreView = useSkillStore((state) => state.setStoreView);
  const skillProjects = useSettingsStore((state) => state.skillProjects);
  const addSkillProject = useSettingsStore((state) => state.addSkillProject);
  const updateSkillProject = useSettingsStore(
    (state) => state.updateSkillProject,
  );
  const removeSkillProject = useSettingsStore(
    (state) => state.removeSkillProject,
  );
  const deployedPlatformsBySkillId = useSkillStore(
    (state) => state.deployedPlatformsBySkillId,
  );

  const {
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
  } = useProjectAgentDistribution();

  const [editingProject, setEditingProject] = useState<SkillProject | null>(
    null,
  );
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [isImportingPath, setIsImportingPath] = useState<string | null>(null);
  const [isDeployingPath, setIsDeployingPath] = useState<string | null>(null);
  const [isRemovingPath, setIsRemovingPath] = useState<string | null>(null);
  const [isLibraryImportModalOpen, setIsLibraryImportModalOpen] =
    useState(false);
  const [isImportingLibrarySkills, setIsImportingLibrarySkills] =
    useState(false);
  const [selectedProjectSkillPath, setSelectedProjectSkillPath] = useState<
    string | null
  >(null);
  const [projectPendingDelete, setProjectPendingDelete] =
    useState<SkillProject | null>(null);
  const [projectSkillFilter, setProjectSkillFilter] =
    useState<SkillScanListFilter>("all");
  const [projectAgentFilter, setProjectAgentFilter] =
    useState<ProjectSkillAgentFilter>("all");
  const [selectedProjectPaths, setSelectedProjectPaths] = useState<
    Set<string>
  >(new Set());
  const [isBatchImportingSkills, setIsBatchImportingSkills] = useState(false);
  const [isBatchRemovingSkills, setIsBatchRemovingSkills] = useState(false);
  const [isBatchRemoveConfirmOpen, setIsBatchRemoveConfirmOpen] =
    useState(false);
  const autoScannedProjectIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (skillProjects.length === 0) {
      if (selectedProjectId !== null) {
        selectProject(null);
      }
      return;
    }

    const hasSelectedProject = skillProjects.some(
      (project) => project.id === selectedProjectId,
    );
    if (!hasSelectedProject) {
      selectProject(skillProjects[0].id);
    }
  }, [selectProject, selectedProjectId, skillProjects]);

  const selectedProject = useMemo(() => {
    if (!selectedProjectId) {
      return skillProjects[0] ?? null;
    }
    return (
      skillProjects.find((project) => project.id === selectedProjectId) ?? null
    );
  }, [selectedProjectId, skillProjects]);

  const currentProjectState =
    (selectedProject && projectScanState[selectedProject.id]) || null;
  const currentProjectDeployTargets = useMemo(
    () => (selectedProject ? getProjectDeployTargets(selectedProject) : []),
    [selectedProject],
  );

  const importedLibrarySkillLookup = useMemo(() => {
    return buildSkillLibraryIdentityLookup(skills);
  }, [skills]);

  const getImportedLibrarySkill = useCallback(
    (scannedSkill: ScannedSkill): Skill | null => {
      return matchScannedSkillWithLookup(
        scannedSkill,
        importedLibrarySkillLookup,
      );
    },
    [importedLibrarySkillLookup],
  );

  const projectSkillRows = useMemo(() => {
    return (currentProjectState?.scannedSkills || []).map((scannedSkill) => {
      const importedSkill = getImportedLibrarySkill(scannedSkill);
      const isInMySkills = Boolean(importedSkill);
      const isExternalInstall = isExternalScannedSkillInstall(
        scannedSkill,
        isInMySkills,
      );
      return { scannedSkill, importedSkill, isInMySkills, isExternalInstall };
    });
  }, [currentProjectState?.scannedSkills, getImportedLibrarySkill]);

  const projectSkillStats = useMemo(() => {
    return projectSkillRows.reduce(
      (stats, { scannedSkill, isInMySkills, isExternalInstall }) => {
        stats.total += 1;
        if (isInMySkills) {
          stats.managed += 1;
        } else {
          stats.unmanaged += 1;
        }
        if (!isExternalInstall && scannedSkill.installMode === "symlink") {
          stats.symlink += 1;
        }
        if (!isExternalInstall && scannedSkill.installMode !== "symlink") {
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
  }, [projectSkillRows]);

  const visibleProjectSkills = useMemo(() => {
    const searchVisible = new Set(
      filterVisibleScannedSkills(
        projectSkillRows.map(({ scannedSkill }) => scannedSkill),
        searchQuery,
      ),
    );
    return projectSkillRows.filter(
      ({ scannedSkill, importedSkill, isInMySkills, isExternalInstall }) => {
        if (!searchVisible.has(scannedSkill)) {
          return false;
        }
        if (projectSkillFilter === "managed" && !isInMySkills) {
          return false;
        }
        if (projectSkillFilter === "unmanaged" && isInMySkills) {
          return false;
        }
        if (
          projectSkillFilter === "copy" &&
          (isExternalInstall || scannedSkill.installMode === "symlink")
        ) {
          return false;
        }
        if (
          projectSkillFilter === "symlink" &&
          (isExternalInstall || scannedSkill.installMode !== "symlink")
        ) {
          return false;
        }
        return matchesProjectAgentFilter(
          {
            isInMySkills,
            deployedPlatforms: importedSkill
              ? deployedPlatformsBySkillId[importedSkill.id]
              : null,
          },
          projectAgentFilter,
        );
      },
    );
  }, [
    deployedPlatformsBySkillId,
    projectAgentFilter,
    projectSkillFilter,
    projectSkillRows,
    searchQuery,
  ]);

  useEffect(() => {
    if (!visibleProjectSkills.length && selectedProjectSkillPath !== null) {
      setSelectedProjectSkillPath(null);
      return;
    }

    if (!selectedProjectSkillPath) {
      return;
    }

    const stillExists = visibleProjectSkills.some(
      (row) => row.scannedSkill.localPath === selectedProjectSkillPath,
    );
    if (!stillExists) {
      setSelectedProjectSkillPath(null);
    }
  }, [selectedProjectSkillPath, visibleProjectSkills]);

  useEffect(() => {
    setSelectedProjectSkillPath(null);
    setProjectSkillFilter("all");
    setProjectAgentFilter("all");
    setSelectedProjectPaths(new Set());
  }, [selectedProjectId]);

  useEffect(() => {
    setSelectedProjectPaths((current) => {
      if (current.size === 0) {
        return current;
      }
      const existing = new Set(
        projectSkillRows.map((row) => row.scannedSkill.localPath),
      );
      const next = new Set([...current].filter((path) => existing.has(path)));
      return next.size === current.size ? current : next;
    });
  }, [projectSkillRows]);

  const toggleProjectSkillSelected = useCallback((localPath: string) => {
    setSelectedProjectPaths((current) => {
      const next = new Set(current);
      if (next.has(localPath)) {
        next.delete(localPath);
      } else {
        next.add(localPath);
      }
      return next;
    });
  }, []);

  const handleSelectAllVisibleProjectSkills = useCallback(() => {
    setSelectedProjectPaths(
      new Set(visibleProjectSkills.map((row) => row.scannedSkill.localPath)),
    );
  }, [visibleProjectSkills]);

  const handleOpenCreate = useCallback(() => {
    setEditingProject(null);
    setIsProjectModalOpen(true);
  }, []);

  const handleAddProjectDeployTarget = useCallback(async () => {
    if (!selectedProject) {
      return;
    }

    const selectedPath = await window.electron?.selectFolder?.();
    if (!selectedPath) {
      return;
    }

    updateSkillProject(selectedProject.id, {
      deployTargets: [...currentProjectDeployTargets, selectedPath],
    });
  }, [currentProjectDeployTargets, selectedProject, updateSkillProject]);

  useEffect(() => {
    const handleOpenProjectModal = () => {
      handleOpenCreate();
    };

    document.addEventListener(
      OPEN_CREATE_SKILL_PROJECT_MODAL_EVENT,
      handleOpenProjectModal,
    );

    return () => {
      document.removeEventListener(
        OPEN_CREATE_SKILL_PROJECT_MODAL_EVENT,
        handleOpenProjectModal,
      );
    };
  }, [handleOpenCreate]);

  const handleSaveProject = async (input: {
    name: string;
    rootPath: string;
    scanPaths: string[];
  }): Promise<boolean> => {
    try {
      if (editingProject) {
        updateSkillProject(editingProject.id, input);
        showToast(t("skill.projectUpdated", "Project updated"), "success");
      } else {
        const createdProject = addSkillProject(input);
        selectProject(createdProject.id);
        showToast(
          t(
            "skill.projectCreatedAndScanning",
            "Project added. Scanning now...",
          ),
          "success",
        );
        await handleScanProject(createdProject, { suppressToast: true });
      }
      return true;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      showToast(
        errorMessage === "Skill project name and rootPath are required"
          ? t(
              "skill.projectFormRequired",
              "Project name and root path are required.",
            )
          : errorMessage === "Skill project root path already exists"
            ? t(
                "skill.projectRootPathExists",
                "This project root path is already registered.",
              )
            : errorMessage ||
              t("skill.projectSaveFailed", "Failed to save project"),
        "error",
      );
      return false;
    }
  };

  const handleConfirmDeleteProject = () => {
    if (!projectPendingDelete) {
      return;
    }

    const currentIndex = skillProjects.findIndex(
      (project) => project.id === projectPendingDelete.id,
    );
    const nextProject =
      skillProjects[currentIndex + 1] ||
      skillProjects[currentIndex - 1] ||
      null;

    removeSkillProject(projectPendingDelete.id);
    selectProject(nextProject?.id ?? null);
    setSelectedProjectSkillPath(null);
    setProjectPendingDelete(null);
    showToast(t("skill.projectDeleted", "Project removed"), "success");
  };

  const handleScanProject = useCallback(
    async (
      project: SkillProject,
      options?: { suppressToast?: boolean; suppressErrorToast?: boolean },
    ) => {
      try {
        const scanned = await scanProjectSkills(project);
        updateSkillProject(project.id, { lastScannedAt: Date.now() });
        if (!options?.suppressToast) {
          showToast(
            t("skill.projectScanComplete", {
              count: scanned.length,
              defaultValue: `Scanned ${scanned.length} skills`,
            }),
            "success",
          );
        }
        return scanned;
      } catch (error) {
        if (!options?.suppressErrorToast) {
          showToast(
            error instanceof Error
              ? error.message
              : t("skill.projectScanFailed", "Failed to scan project skills"),
            "error",
          );
        }
        throw error;
      }
    },
    [scanProjectSkills, showToast, t, updateSkillProject],
  );

  const hydrateScannedSkillInstructions = async (
    scannedSkill: ScannedSkill,
  ): Promise<ScannedSkill> => {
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

  const handleImportProjectSkill = async (
    scannedSkill: ScannedSkill,
    importMode: "copy" | "symlink",
  ) => {
    setIsImportingPath(scannedSkill.localPath);
    try {
      const hydratedScannedSkill = await hydrateScannedSkillInstructions(
        scannedSkill,
      );
      const result = await importScannedSkills(
        [hydratedScannedSkill],
        undefined,
        importMode,
      );
      if (result.importedCount === 0) {
        throw new Error(
          result.failed[0]?.reason ||
            result.skipped[0]?.reason ||
            t("skill.importFailed", "Failed to import skills"),
        );
      }

      showToast(
        t("skill.projectImportSuccess", {
          mode:
            importMode === "symlink"
              ? t("skill.symlink", "Symlink")
              : t("skill.copyMode", "Copy"),
          defaultValue: "Imported to My Skills ({{mode}})",
        }),
        "success",
      );
      await loadDeployedStatus({ force: true });
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : t("skill.importFailed", "Failed to import skills"),
        "error",
      );
    } finally {
      setIsImportingPath(null);
    }
  };

  const selectedImportableRows = useMemo(
    () =>
      visibleProjectSkills.filter(
        ({ scannedSkill, isInMySkills }) =>
          selectedProjectPaths.has(scannedSkill.localPath) && !isInMySkills,
      ),
    [selectedProjectPaths, visibleProjectSkills],
  );

  const selectedRemovableRows = useMemo(
    () =>
      visibleProjectSkills.filter(({ scannedSkill }) =>
        selectedProjectPaths.has(scannedSkill.localPath),
      ),
    [selectedProjectPaths, visibleProjectSkills],
  );

  const handleBatchImportProjectSkills = async () => {
    if (selectedImportableRows.length === 0) {
      return;
    }
    setIsBatchImportingSkills(true);
    try {
      const hydratedSkills = await Promise.all(
        selectedImportableRows.map(({ scannedSkill }) =>
          hydrateScannedSkillInstructions(scannedSkill),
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
      setSelectedProjectPaths(new Set());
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
      setIsBatchImportingSkills(false);
    }
  };

  const handleBatchDistribute = useCallback(async () => {
    const rows = visibleProjectSkills.filter((row) =>
      selectedProjectPaths.has(row.scannedSkill.localPath),
    );
    const opened = await requestBatchDistribute(rows);
    if (opened) {
      setSelectedProjectPaths(new Set());
    }
  }, [requestBatchDistribute, selectedProjectPaths, visibleProjectSkills]);

  const handleConfirmBatchRemoveProjectSkills = async () => {    if (!selectedProject || selectedRemovableRows.length === 0) {
      setIsBatchRemoveConfirmOpen(false);
      return;
    }
    setIsBatchRemovingSkills(true);
    let succeeded = 0;
    let failed = 0;
    try {
      for (const { scannedSkill } of selectedRemovableRows) {
        try {
          await window.api.skill.deleteLocalFileByPath(
            scannedSkill.localPath,
            ".",
          );
          succeeded += 1;
        } catch (error) {
          console.error(
            `Failed to remove project skill at ${scannedSkill.localPath}:`,
            error,
          );
          failed += 1;
        }
      }
      if (succeeded > 0) {
        setSelectedProjectPaths(new Set());
        setSelectedProjectSkillPath(null);
        await handleScanProject(selectedProject, { suppressToast: true });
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
          t("skill.scanBatchRemoveSuccess", {
            count: succeeded,
            defaultValue: `Removed ${succeeded} skill(s) from project`,
          }),
          "success",
        );
      }
    } finally {
      setIsBatchRemovingSkills(false);
      setIsBatchRemoveConfirmOpen(false);
    }
  };

  const handleRemoveProjectSkill = useCallback(
    async (scannedSkill: ScannedSkill) => {
      if (!selectedProject) {
        return;
      }

      setIsRemovingPath(scannedSkill.localPath);
      try {
        await window.api.skill.deleteLocalFileByPath(
          scannedSkill.localPath,
          ".",
        );
        await handleScanProject(selectedProject, { suppressToast: true });
        showToast(
          t("skill.removeFromProjectSuccess", "Removed from project"),
          "success",
        );
        setSelectedProjectSkillPath(null);
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : t(
                "skill.removeFromProjectFailed",
                "Failed to remove project skill",
              ),
          "error",
        );
      } finally {
        setIsRemovingPath(null);
      }
    },
    [
      handleScanProject,
      selectedProject,
      setSelectedProjectSkillPath,
      showToast,
      t,
    ],
  );

  useEffect(() => {
    if (!selectedProject) {
      return;
    }

    const scanState = projectScanState[selectedProject.id];
    if (scanState?.isScanning || scanState?.scannedAt || scanState?.error) {
      return;
    }

    if (autoScannedProjectIdsRef.current.has(selectedProject.id)) {
      return;
    }

    autoScannedProjectIdsRef.current.add(selectedProject.id);
    void handleScanProject(selectedProject, { suppressToast: true }).catch(
      () => {
        return undefined;
      },
    );
  }, [handleScanProject, projectScanState, selectedProject]);

  const selectedRow = useMemo(
    () =>
      visibleProjectSkills.find(
        (row) => row.scannedSkill.localPath === selectedProjectSkillPath,
      ) ?? null,
    [selectedProjectSkillPath, visibleProjectSkills],
  );

  const selectedScannedSkill = selectedRow?.scannedSkill ?? null;

  const selectedImportedSkill = selectedRow?.importedSkill ?? null;

  const selectedDetailSkill = useMemo(() => {
    if (!selectedProject || !selectedScannedSkill) {
      return null;
    }
    return buildProjectDetailSkill({
      scannedSkill: selectedScannedSkill,
      importedSkill: selectedImportedSkill,
      projectName: selectedProject.name,
      projectRootPath: selectedProject.rootPath,
      projectDeployTargets: currentProjectDeployTargets,
    });
  }, [
    currentProjectDeployTargets,
    selectedImportedSkill,
    selectedProject,
    selectedScannedSkill,
  ]);

  const handleDeployProjectSkill = useCallback(
    async (targetDirs: string[]) => {
      if (!selectedProject || !selectedDetailSkill || targetDirs.length === 0) {
        return;
      }

      const sourcePath =
        selectedDetailSkill.local_repo_path ||
        selectedDetailSkill.source_url ||
        "";
      if (!sourcePath.trim()) {
        showToast(
          t(
            "skill.projectDeployMissingSource",
            "Missing local skill source path.",
          ),
          "error",
        );
        return;
      }

      const deployableTargetDirs = getDeployableProjectTargetDirs(
        sourcePath,
        selectedDetailSkill.name,
        targetDirs,
      );
      if (deployableTargetDirs.length === 0) {
        showToast(
          t(
            "skill.projectDeployAlreadyAtTarget",
            "This skill is already inside the selected project target folders.",
          ),
          "warning",
        );
        return;
      }

      setIsDeployingPath(sourcePath);
      try {
        await Promise.all(
          deployableTargetDirs.map((targetDir) =>
            window.api.skill.copyRepoByPathToDirectory(
              sourcePath,
              selectedDetailSkill.name,
              targetDir,
            ),
          ),
        );
        await handleScanProject(selectedProject, { suppressToast: true });
        showToast(
          t("skill.projectDeploySuccess", {
            count: deployableTargetDirs.length,
            defaultValue: "Deployed to {{count}} project folder(s).",
          }),
          "success",
        );
      } catch (error) {
        showToast(
          t("skill.projectDeployFailed", {
            reason: error instanceof Error ? error.message : String(error),
            defaultValue: "Failed to deploy project skill: {{reason}}",
          }),
          "error",
        );
      } finally {
        setIsDeployingPath(null);
      }
    },
    [handleScanProject, selectedDetailSkill, selectedProject, showToast, t],
  );

  const handleImportLibrarySkillsToProject = useCallback(
    async ({
      skillIds,
      targetDirs,
      importMode,
    }: {
      skillIds: string[];
      targetDirs: string[];
      importMode: "copy" | "symlink";
    }) => {
      if (
        !selectedProject ||
        skillIds.length === 0 ||
        targetDirs.length === 0
      ) {
        return;
      }

      const selectedLibrarySkills = skills.filter((skill) =>
        skillIds.includes(skill.id),
      );

      setIsImportingLibrarySkills(true);
      try {
        const ensuredRepoPaths = await Promise.all(
          selectedLibrarySkills.map(async (skill) => {
            const repoPath = await window.api.skill.getRepoPath(skill.id);
            if (!repoPath) {
              throw new Error(
                `${skill.name}: ${t(
                  "skill.projectDeployMissingSource",
                  "Missing local skill source path.",
                )}`,
              );
            }
            return {
              skill,
              repoPath,
            };
          }),
        );

        const scannedProjectSkills = currentProjectState?.scannedSkills ?? [];
        const copyJobs = ensuredRepoPaths.flatMap(({ skill, repoPath }) =>
          getProjectTargetDirsRequiringDeployment(
            scannedProjectSkills,
            skill,
            targetDirs,
          ).map((targetDir) => ({
            repoPath,
            skill,
            targetDir,
          })),
        );

        if (copyJobs.length === 0) {
          showToast(
            t(
              "skill.projectImportAlreadyExists",
              "Selected skills are already imported into the selected project folders.",
            ),
            "warning",
          );
          return;
        }

        await Promise.all(
          copyJobs.map(({ skill, repoPath, targetDir }) =>
            window.api.skill.copyRepoByPathToDirectory(
              repoPath,
              skill.name,
              targetDir,
              { ifExists: "overwrite", mode: importMode },
            ),
          ),
        );
        setIsLibraryImportModalOpen(false);
        showToast(
          t("skill.projectImportLibrarySuccess", {
            count: selectedLibrarySkills.length,
            mode:
              importMode === "symlink"
                ? t("skill.symlink", "Symlink")
                : t("skill.copyMode", "Copy"),
            targets: getTargetSummary(targetDirs, selectedProject.rootPath),
            defaultValue:
              "Imported {{count}} library skill(s) into this project via {{mode}} ({{targets}}).",
          }),
          "success",
        );
        void handleScanProject(selectedProject, {
          suppressToast: true,
          suppressErrorToast: true,
        }).catch(() => {
          showToast(
            t("skill.projectImportLibraryRescanFailed", {
              defaultValue:
                "Import completed, but AgentsHub could not refresh the project list. Please rescan manually.",
            }),
            "warning",
          );
        });
      } catch (error) {
        showToast(
          t("skill.projectDeployFailed", {
            reason: error instanceof Error ? error.message : String(error),
            defaultValue: "Failed to deploy project skill: {{reason}}",
          }),
          "error",
        );
      } finally {
        setIsImportingLibrarySkills(false);
      }
    },
    [
      currentProjectState?.scannedSkills,
      handleScanProject,
      selectedProject,
      showToast,
      skills,
      t,
    ],
  );

  const handleOpenProjectSkillDetail = useCallback(
    (scannedSkill: ScannedSkill) => {
      setStoreView("projects");
      selectSkill(null);
      setSelectedProjectSkillPath(scannedSkill.localPath);
    },
    [selectSkill, setStoreView],
  );

  const handleBackToProjectSkills = useCallback(() => {
    setStoreView("projects");
    selectSkill(null);
    setSelectedProjectSkillPath(null);
  }, [selectSkill, setStoreView]);

  const isShowingProjectDetail = Boolean(
    selectedScannedSkill && selectedDetailSkill,
  );

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      {isShowingProjectDetail ? (
        <SkillFullDetailPage
          overrideSkill={selectedDetailSkill ?? undefined}
          projectContext={
            selectedScannedSkill && selectedProject
              ? {
                  scannedSkill: selectedScannedSkill,
                  importedSkill: selectedImportedSkill,
                  projectName: selectedProject.name,
                  projectRootPath: selectedProject.rootPath,
                  projectDeployTargets: currentProjectDeployTargets,
                }
              : null
          }
          projectActions={
            selectedScannedSkill
              ? {
                  isDeploying:
                    isDeployingPath === selectedScannedSkill.localPath,
                  isImporting:
                    isImportingPath === selectedScannedSkill.localPath,
                  isRemoving: isRemovingPath === selectedScannedSkill.localPath,
                  onAddDeployTarget: handleAddProjectDeployTarget,
                  onDeployToProjectTargets: handleDeployProjectSkill,
                  onImport: () =>
                    handleImportProjectSkill(selectedScannedSkill, "copy"),
                  onOpenManagedSkill: selectedImportedSkill
                    ? () => {
                        setStoreView("my-skills");
                        selectSkill(selectedImportedSkill.id);
                      }
                    : undefined,
                  onRemoveFromProject: () =>
                    handleRemoveProjectSkill(selectedScannedSkill),
                }
              : null
          }
          onBack={handleBackToProjectSkills}
        />
      ) : (
        <>
          <div className="w-80 shrink-0 border-r border-border app-wallpaper-panel-strong">
            <div className={PROJECT_SECTION_HEADER_CLASS}>
              <div className="flex h-full items-start justify-between gap-4 px-4 py-4">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-foreground">
                    {t("nav.projects", "Projects")}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {t(
                      "skill.projectsSidebarHint",
                      "Register project directories and manage their local skills.",
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white transition-colors hover:bg-primary/90"
                  aria-label={t("skill.addProject", "Add Project")}
                  title={t("skill.addProject", "Add Project")}
                >
                  <FolderPlusIcon aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2 overflow-y-auto p-3">
              {skillProjects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  <FolderIcon className="mx-auto mb-3 h-10 w-10 opacity-30" />
                  <div className="font-medium text-foreground">
                    {t("skill.noProjects", "No projects yet")}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {t(
                      "skill.noProjectsHint",
                      "Add a project root to scan and manage project-local skills.",
                    )}
                  </div>
                </div>
              ) : (
                skillProjects.map((project) => {
                  const isActive = selectedProject?.id === project.id;
                  const scanState = projectScanState[project.id];
                  return (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => selectProject(project.id)}
                      className={`w-full rounded-2xl border px-4 py-3 text-left transition-colors ${
                        isActive
                          ? "border-primary/40 bg-primary/5"
                          : "border-border app-wallpaper-surface hover:bg-accent"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-sm font-semibold text-primary">
                            {getProjectInitial(project.name)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-foreground">
                              {project.name}
                            </div>
                            <div className="mt-1 truncate text-[11px] text-muted-foreground">
                              {project.rootPath}
                            </div>
                          </div>
                        </div>
                        {scanState?.isScanning ? (
                          <Loader2Icon
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 animate-spin text-primary"
                          />
                        ) : null}
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          {t("skill.projectSkillCount", {
                            count: scanState?.scannedSkills.length || 0,
                            defaultValue: `${scanState?.scannedSkills.length || 0} skills`,
                          })}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-1 overflow-hidden">
            {selectedProject ? (
              <div
                key={selectedProject.id}
                data-testid="project-detail-shell"
                data-project-id={selectedProject.id}
                className="min-w-0 flex-1 overflow-hidden animate-in fade-in slide-in-from-right-3 duration-smooth"
              >
                <div className="flex h-full min-h-0 flex-col overflow-hidden">
                  <div className={PROJECT_SECTION_HEADER_CLASS}>
                    <div className="flex h-full items-start justify-between gap-4 px-6 py-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-base font-semibold text-primary">
                            {getProjectInitial(selectedProject.name)}
                          </div>
                          <h2 className="truncate text-xl font-semibold text-foreground">
                            {selectedProject.name}
                          </h2>
                        </div>
                        <div className="mt-1.5 space-y-1 text-sm text-muted-foreground">
                          <div className="line-clamp-1 break-all">
                            {selectedProject.rootPath}
                          </div>
                          <div className="text-xs">
                            {t("skill.projectSkillCount", {
                              count:
                                currentProjectState?.scannedSkills.length || 0,
                              defaultValue: `${currentProjectState?.scannedSkills.length || 0} skills`,
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 self-end">
                        <button
                          type="button"
                          onClick={() =>
                            void handleScanProject(selectedProject)
                          }
                          disabled={currentProjectState?.isScanning}
                          aria-label={t("common.refresh", "Refresh")}
                          title={t("common.refresh", "Refresh")}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border app-wallpaper-surface text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-60"
                        >
                          {currentProjectState?.isScanning ? (
                            <Loader2Icon
                              aria-hidden="true"
                              className="h-4 w-4 animate-spin"
                            />
                          ) : (
                            <RefreshCwIcon
                              aria-hidden="true"
                              className="h-4 w-4"
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProject(selectedProject);
                            setIsProjectModalOpen(true);
                          }}
                          aria-label={t("common.edit", "Edit")}
                          title={t("common.edit", "Edit")}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border app-wallpaper-surface text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                        >
                          <PencilIcon aria-hidden="true" className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setProjectPendingDelete(selectedProject)
                          }
                          aria-label={t(
                            "skill.deleteProjectTitle",
                            "Delete project",
                          )}
                          title={t(
                            "skill.deleteProjectTitle",
                            "Delete project",
                          )}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/5 text-destructive transition-colors hover:border-destructive/30 hover:bg-destructive/10"
                        >
                          <TrashIcon aria-hidden="true" className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {currentProjectState?.error ? (
                    <div className="mx-6 mt-4 rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                      {currentProjectState.error}
                    </div>
                  ) : null}

                  {(currentProjectState?.scannedSkills.length || 0) > 0 ? (
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-2.5">
                      <SkillScanFilterBar
                        stats={projectSkillStats}
                        value={projectSkillFilter}
                        onChange={setProjectSkillFilter}
                        testIdPrefix="project-skill-filter"
                        t={t}
                      />
                      <select
                        data-testid="project-skill-agent-filter"
                        aria-label={t(
                          "skill.projectAgentFilterLabel",
                          "Filter by agent distribution",
                        )}
                        value={projectAgentFilter}
                        onChange={(event) =>
                          setProjectAgentFilter(
                            event.target.value as ProjectSkillAgentFilter,
                          )
                        }
                        className="h-8 shrink-0 rounded-lg border border-border bg-background/60 px-2 text-xs text-foreground transition-colors hover:border-primary/30 focus:outline-none"
                      >
                        <option value="all">
                          {t("skill.projectAgentFilterAll", "All agents")}
                        </option>
                        <option value="undeployed">
                          {t(
                            "skill.projectAgentFilterUndeployed",
                            "Not distributed",
                          )}
                        </option>
                        {availablePlatforms.map((platform) => (
                          <option key={platform.id} value={platform.id}>
                            {platform.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <div className="min-h-0 flex-1 overflow-y-auto p-6">
                    <SkillScanBatchBar
                      selectedCount={selectedProjectPaths.size}
                      visibleCount={visibleProjectSkills.length}
                      busy={
                        isBatchImportingSkills ||
                        isBatchRemovingSkills ||
                        isBatchDistributing
                      }
                      onSelectAll={handleSelectAllVisibleProjectSkills}
                      onClearSelection={() =>
                        setSelectedProjectPaths(new Set())
                      }
                      t={t}
                      actions={[
                        {
                          id: "import",
                          label: t(
                            "skill.scanBatchImportToLibrary",
                            "Import to My Skills",
                          ),
                          onClick: () =>
                            void handleBatchImportProjectSkills(),
                          disabled: selectedImportableRows.length === 0,
                          variant: "primary",
                        },
                        {
                          id: "distribute",
                          label: t(
                            "skill.scanBatchDistributeToAgents",
                            "Distribute to Agents",
                          ),
                          onClick: () => void handleBatchDistribute(),
                          disabled: selectedRemovableRows.length === 0,
                          variant: "primary",
                        },
                        {
                          id: "remove",
                          label: t(
                            "skill.scanBatchRemoveFromProject",
                            "Remove from Project",
                          ),
                          onClick: () => setIsBatchRemoveConfirmOpen(true),
                          disabled: selectedRemovableRows.length === 0,
                          variant: "destructive",
                        },
                      ]}
                    />
                    {(currentProjectState?.scannedSkills.length || 0) === 0 ? (
                      <div className="flex min-h-[280px] flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-accent/10 px-6 text-center text-muted-foreground">
                        <SearchIcon className="mb-4 h-10 w-10 opacity-30" />
                        <div className="text-base font-semibold text-foreground">
                          {t(
                            "skill.projectNoScanResults",
                            "No scanned skills yet",
                          )}
                        </div>
                        <div className="mt-2 max-w-xl text-sm text-muted-foreground">
                          {t(
                            "skill.projectNoScanResultsHint",
                            "Run a scan to discover SKILL.md files inside this project, then choose whether to import them into AgentsHub or just manage the source paths directly.",
                          )}
                        </div>
                      </div>
                    ) : visibleProjectSkills.length === 0 ? (
                      <ScanFilteredEmptyState
                        className="flex min-h-[240px] flex-col items-center justify-center rounded-3xl bg-accent/10"
                        onClearFilters={() => {
                          setProjectSkillFilter("all");
                          setProjectAgentFilter("all");
                          setSearchQuery("");
                        }}
                      />
                    ) : (
                      <div
                        data-testid="project-skills-list"
                        className="space-y-2"
                      >
                        {visibleProjectSkills.map((row) => {
                          const { scannedSkill } = row;
                          const importedSkill = row.importedSkill;
                          const isInMySkills = row.isInMySkills;
                          const isExternalInstall = row.isExternalInstall;
                          const deployedPlatforms =
                            isInMySkills && importedSkill
                              ? resolveDeployedPlatformIds(
                                  deployedPlatformsBySkillId[
                                    importedSkill.id
                                  ],
                                  availablePlatformIds,
                                )
                              : [];
                          const busyPlatformIds = importedSkill
                            ? Array.from(busyDeployKeys)
                                .filter((key) =>
                                  key.startsWith(`${importedSkill.id}:`),
                                )
                                .map((key) =>
                                  key.slice(importedSkill.id.length + 1),
                                )
                            : [];

                          return (
                            <article
                              key={scannedSkill.filePath}
                              data-testid="project-skill-card"
                              className="group rounded-2xl border border-border app-wallpaper-surface transition-colors hover:border-primary/30 hover:bg-accent/30"
                            >
                              <div className="grid min-h-[124px] grid-cols-[auto_minmax(0,1fr)_12rem] items-stretch gap-4 px-4 py-4 max-[760px]:grid-cols-1 max-[760px]:items-start">
                                <div className="flex items-start pt-1">
                                  <Checkbox
                                    checked={selectedProjectPaths.has(
                                      scannedSkill.localPath,
                                    )}
                                    onChange={() =>
                                      toggleProjectSkillSelected(
                                        scannedSkill.localPath,
                                      )
                                    }
                                    ariaLabel={`${t("skill.scanBatchSelect", "Select skill")}: ${scannedSkill.name}`}
                                  />
                                </div>
                                <div className="flex min-w-0 flex-col self-stretch">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenProjectSkillDetail(
                                        scannedSkill,
                                      )
                                    }
                                    className="min-w-0 text-left"
                                  >
                                    <div className="flex min-w-0 items-start gap-3">
                                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-semibold text-primary">
                                        {getProjectInitial(scannedSkill.name)}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                                          <div className="truncate text-base font-semibold text-foreground">
                                            {scannedSkill.name}
                                          </div>
                                          {scannedSkill.version ? (
                                            <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                              v{scannedSkill.version}
                                            </span>
                                          ) : null}
                                          {isInMySkills ? (
                                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-300">
                                              <CheckCircle2Icon
                                                aria-hidden="true"
                                                className="h-3 w-3"
                                              />
                                              {t(
                                                "skill.inMySkillsBadge",
                                                "In My Skills",
                                              )}
                                            </span>
                                          ) : null}
                                        </div>
                                        <div className="mt-1.5 line-clamp-2 min-h-12 max-w-3xl text-sm leading-6 text-muted-foreground">
                                          {scannedSkill.description ||
                                            scannedSkill.author}
                                        </div>
                                        <div className="mt-2 truncate font-mono text-[11px] text-muted-foreground">
                                          {inferScannedSkillDisplayPath(
                                            scannedSkill.localPath,
                                          )}
                                        </div>
                                        {scannedSkill.installMode ===
                                          "symlink" &&
                                        scannedSkill.symlinkTargetPath ? (
                                          <div
                                            data-testid="project-skill-symlink-target"
                                            className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
                                            title={scannedSkill.symlinkTargetPath}
                                          >
                                            <span className="text-primary/70">
                                              ↳
                                            </span>{" "}
                                            {t(
                                              "skill.symlinkTargetLabel",
                                              "Links to",
                                            )}
                                            : {scannedSkill.symlinkTargetPath}
                                          </div>
                                        ) : null}
                                      </div>
                                    </div>
                                  </button>
                                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                    {isExternalInstall ? (
                                      <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                        {t(
                                          "skill.externalInstall",
                                          "External install",
                                        )}
                                      </span>
                                    ) : (
                                      <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                                        {scannedSkill.installMode ===
                                        "symlink"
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
                                    {availablePlatforms.length > 0 ? (
                                      <ProjectSkillAgentToggleRow
                                        platforms={availablePlatforms.map(
                                          (platform) => ({
                                            id: platform.id,
                                            name: platform.name,
                                          }),
                                        )}
                                        deployedPlatformIds={deployedPlatforms}
                                        busyPlatformIds={busyPlatformIds}
                                        onToggle={(platformId, next) => {
                                          if (row.importedSkill) {
                                            void togglePlatformDeploy(
                                              row.importedSkill,
                                              platformId,
                                              next,
                                            );
                                            return;
                                          }
                                          if (next) {
                                            requestSingleDistribute(
                                              row,
                                              platformId,
                                            );
                                          }
                                        }}
                                        labelFor={(name, next) =>
                                          next
                                            ? t("skill.projectAgentUndeployFrom", {
                                                name,
                                                defaultValue: `Undeploy from ${name}`,
                                              })
                                            : t("skill.projectAgentDeployTo", {
                                                name,
                                                defaultValue: `Deploy to ${name}`,
                                              })
                                        }
                                      />
                                    ) : null}
                                  </div>
                                </div>
                                <div
                                  data-testid="project-skill-actions"
                                  className="flex w-full shrink-0 items-end justify-end gap-2 self-end justify-self-end max-[760px]:justify-start"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void window.electron?.openPath?.(
                                        scannedSkill.localPath,
                                      )
                                    }
                                    aria-label={t(
                                      "skill.openSkillFolder",
                                      "Open Folder",
                                    )}
                                    title={t(
                                      "skill.openSkillFolder",
                                      "Open Folder",
                                    )}
                                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                  >
                                    <FolderOpenIcon
                                      aria-hidden="true"
                                      className="h-4 w-4"
                                    />
                                  </button>
                                  {isInMySkills && importedSkill ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setStoreView("my-skills");
                                          selectSkill(importedSkill.id);
                                        }}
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
                                      <button
                                        type="button"
                                        onClick={() =>
                                          requestSingleDistribute(row)
                                        }
                                        aria-label={t(
                                          "skill.importAndDistribute",
                                          "Distribute",
                                        )}
                                        title={t(
                                          "skill.importAndDistribute",
                                          "Distribute",
                                        )}
                                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-white transition-colors hover:bg-primary/90"
                                      >
                                        <SendIcon
                                          aria-hidden="true"
                                          className="h-4 w-4"
                                        />
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        data-testid="project-skill-distribute"
                                        onClick={() =>
                                          requestSingleDistribute(row)
                                        }
                                        disabled={isImportingForDistribute}
                                        aria-label={t(
                                          "skill.projectDistributeToAgents",
                                          "Distribute to Agents",
                                        )}
                                        title={t(
                                          "skill.projectDistributeToAgents",
                                          "Distribute to Agents",
                                        )}
                                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/5 text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
                                      >
                                        <SendIcon
                                          aria-hidden="true"
                                          className="h-4 w-4"
                                        />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleImportProjectSkill(
                                            scannedSkill,
                                            "copy",
                                          )
                                        }
                                        disabled={
                                          isImportingPath ===
                                          scannedSkill.localPath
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
                                        {isImportingPath ===
                                        scannedSkill.localPath ? (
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
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleRemoveProjectSkill(
                                        scannedSkill,
                                      )
                                    }
                                    disabled={
                                      isRemovingPath === scannedSkill.localPath
                                    }
                                    aria-label={t(
                                      "skill.removeFromProject",
                                      "Remove from Project",
                                    )}
                                    title={`${t("skill.removeFromProject", "Remove from Project")}: ${scannedSkill.name}`}
                                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/5 text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-60"
                                  >
                                    {isRemovingPath ===
                                    scannedSkill.localPath ? (
                                      <Loader2Icon
                                        aria-hidden="true"
                                        className="h-4 w-4 animate-spin"
                                      />
                                    ) : (
                                      <TrashIcon
                                        aria-hidden="true"
                                        className="h-4 w-4"
                                      />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-border p-3">
                    <button
                      type="button"
                      onClick={() => setIsLibraryImportModalOpen(true)}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary/90"
                    >
                      <BookOpenIcon aria-hidden="true" className="h-4 w-4" />
                      {t("skill.importFromMySkills", "Import from My Skills")}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground">
                <div>
                  <FolderIcon className="mx-auto mb-4 h-12 w-12 opacity-30" />
                  <div className="text-lg font-semibold text-foreground">
                    {t("skill.selectProject", "Select a Project")}
                  </div>
                  <div className="mt-2 text-sm text-muted-foreground">
                    {t(
                      "skill.selectProjectHint",
                      "Choose a registered project on the left or add a new one to start scanning project-local skills.",
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <ProjectFormModal
        isOpen={isProjectModalOpen}
        project={editingProject}
        onClose={() => {
          setIsProjectModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={handleSaveProject}
      />

      <ConfirmDialog
        isOpen={isBatchRemoveConfirmOpen}
        onClose={() => setIsBatchRemoveConfirmOpen(false)}
        onConfirm={() => void handleConfirmBatchRemoveProjectSkills()}
        variant="destructive"
        title={t("skill.scanBatchRemoveConfirmTitle", "Remove selected skills")}
        message={t("skill.scanBatchRemoveConfirmMessage", {
          count: selectedRemovableRows.length,
          defaultValue: `Delete ${selectedRemovableRows.length} selected skill folder(s) from the project directory? This cannot be undone.`,
        })}
        confirmText={t("common.delete", "Delete")}
        cancelText={t("common.cancel", "Cancel")}
        isLoading={isBatchRemovingSkills}
      />

      <ConfirmDialog
        isOpen={projectPendingDelete !== null}
        onClose={() => setProjectPendingDelete(null)}
        onConfirm={handleConfirmDeleteProject}
        variant="destructive"
        title={t("skill.deleteProjectTitle", "Delete project")}
        message={t("skill.deleteProjectMessage", {
          name: projectPendingDelete?.name || "",
          defaultValue:
            'Remove project "{{name}}" from AgentsHub? This only removes the project workspace record and does not delete any files.',
        })}
        confirmText={t("common.delete", "Delete")}
        cancelText={t("common.cancel", "Cancel")}
      />

      {quickInstallSkill ? (
        <SkillQuickInstall
          skill={quickInstallSkill}
          onClose={() => setQuickInstallSkill(null)}
        />
      ) : null}

      <ConfirmDialog
        isOpen={pendingImportSkill !== null}
        onClose={cancelImportAndDistribute}
        onConfirm={() => void confirmImportAndDistribute()}
        title={t(
          "skill.projectDistributeImportConfirmTitle",
          "Import and distribute",
        )}
        message={t("skill.projectDistributeImportConfirmMessage", {
          name: pendingImportSkill?.name ?? "",
          defaultValue: `"${pendingImportSkill?.name ?? ""}" is not in My Skills yet. Import it (copy) first, then choose the agents to distribute to?`,
        })}
        confirmText={t(
          "skill.projectDistributeImportConfirmAction",
          "Import and continue",
        )}
        cancelText={t("common.cancel", "Cancel")}
        isLoading={isImportingForDistribute}
      />

      {batchDeploySkills ? (
        <Suspense fallback={null}>
          <LazySkillBatchDeployDialog
            skills={batchDeploySkills}
            onClose={closeBatchDeploy}
          />
        </Suspense>
      ) : null}

      {renderDirtyOverwriteDialog()}

      <SkillLibraryImportModal
        isOpen={isLibraryImportModalOpen}
        isDeploying={isImportingLibrarySkills}
        onClose={() => setIsLibraryImportModalOpen(false)}
        onPickCustomTarget={() => window.electron?.selectFolder?.()}
        onConfirm={handleImportLibrarySkillsToProject}
        project={selectedProject}
        scannedSkills={currentProjectState?.scannedSkills ?? []}
        skills={skills}
      />
    </div>
  );
}
