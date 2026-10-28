import type {
  CreateSkillParams,
  MCPServerConfig,
  RegistrySkill,
  RegistrySkillInstallOptions,
  RegistrySkillInstallResult,
  SafetyScanAIConfig,
  ScanLocalResult,
  ScannedSkill,
  Skill,
  SkillAnalysisProgressDetail,
  SkillAnalysisRunResult,
  SkillCategory,
  SkillMCPConfig,
  SkillPlatformScanResult,
  SkillProject,
  SkillRepoPublishPreview,
  SkillRepoPublishResult,
  SkillSafetyLevel,
  SkillSafetyScanMode,
  SkillSafetyReport,
  SkillStoreSource,
  SkillUpdateSafetyReview,
  UpdateSkillAnalysisParams,
  UpdateSkillParams,
} from "@agentshub/shared/types";
import type { RegistrySkillUpdateCheck } from "../../services/skill-store-update";
import type { CustomStoreSourceType } from "../../services/skill-store-source";
import type {
  SkillTranslationCacheEntry,
  SkillTranslationLookup,
} from "../../services/skill-translation-cache";
import type {
  AgentSkillScanState,
  ProjectSkillScanState,
} from "../../services/skill-scan-persistence";

export type {
  AgentSkillScanState,
  ProjectSkillScanState,
} from "../../services/skill-scan-persistence";

export type SkillFilterType =
  "all" | "favorites" | "installed" | "deployed" | "pending";
export type SkillViewMode = "gallery" | "list";
export type SkillGalleryColumnMode =
  "auto" | "2" | "3" | "4" | "5" | "6" | "7" | "8";
export type SkillStoreView =
  | "my-skills"
  | "projects"
  | "agents"
  | "index"
  | "workflows"
  | "distribution"
  | "my-repos"
  | "store";

export interface ScannedImportResult {
  importedCount: number;
  importedSkills: Skill[];
  skipped: Array<{ name: string; reason: string }>;
  failed: Array<{ name: string; reason: string }>;
}

export interface SkillSafetyBatchSummary {
  total: number;
  safe: number;
  warn: number;
  highRisk: number;
  blocked: number;
  bySkillId: Record<string, SkillSafetyLevel>;
}

/** Options for one sequential batch update of selected skills. */
export interface SkillBatchUpdateOptions {
  /** Update conflict/local-modified skills by overwriting local changes. */
  overwriteLocalChanges?: boolean;
  /** Invoked before each item starts; index is 0-based. */
  onProgress?: (progress: {
    index: number;
    total: number;
    skillId: string;
    skillName?: string;
    /** Correlation id for the item's package-operation progress events. */
    requestId: string;
  }) => void;
}

/** Terminal per-item outcome of a batch update run. */
export type SkillBatchUpdateItemStatus =
  | "updated"
  | "up-to-date"
  | "conflict"
  | "local-modified"
  | "safety-review-required"
  | "linked-local-blocked"
  | "not-installed"
  | "no-source"
  | "source-unavailable"
  | "baseline-missing"
  | "failed";

/** Result record for one skill inside a batch update run. */
export interface SkillBatchUpdateItemResult {
  skillId: string;
  skillName?: string;
  status: SkillBatchUpdateItemStatus;
  /** Human-readable failure reason; present for failed items. */
  reason?: string;
}

/** Aggregate outcome of one batch update run. */
export interface SkillBatchUpdateSummary {
  succeeded: string[];
  failed: string[];
  itemResults: SkillBatchUpdateItemResult[];
}

/** Session-only progress state of a skill category-analysis run. */
export interface SkillAnalysisProgressState {
  running: boolean;
  phase: SkillAnalysisProgressDetail["phase"] | null;
  index: number;
  total: number;
  skillNames: string[];
}

export type RegistrySkillUpdateResult =
  | { status: "updated"; skill: Skill; check: RegistrySkillUpdateCheck }
  | {
      status: "safety-review-required";
      check: RegistrySkillUpdateCheck;
      review: SkillUpdateSafetyReview;
    }
  | {
      status: "up-to-date";
      skill?: Skill | null;
      check: RegistrySkillUpdateCheck;
    }
  | {
      status: "linked-local-blocked";
      check: RegistrySkillUpdateCheck;
      recommendedAction: "convert-to-managed-copy";
    }
  | {
      status:
        | "conflict"
        | "local-modified"
        | "not-installed"
        | "no-source"
        | "source-unavailable"
        | "baseline-missing";
      check: RegistrySkillUpdateCheck;
    };

export interface SkillState {
  skills: Skill[];
  selectedSkillId: string | null;
  isLoading: boolean;
  error: string | null;

  // View mode
  // 视图模式
  viewMode: SkillViewMode;
  galleryColumns: SkillGalleryColumnMode;

  // Search & Filter
  searchQuery: string;
  filterType: SkillFilterType;
  /** Session-only author filter; null means no author filter. */
  filterAuthor: string | null;
  /** Session-only source filter key; "all" means no source filter. */
  filterSourceKey: string;

  // Skill Store (registry)
  // 技能商店（注册表）
  storeView: SkillStoreView;
  selectedProjectId: string | null;
  projectScanState: Record<string, ProjectSkillScanState>;
  agentScanState: Record<string, AgentSkillScanState>;
  registrySkills: RegistrySkill[];
  isLoadingRegistry: boolean;
  /** Session-only results of the most recent "check all updates" run. */
  skillUpdateStatuses: Record<string, RegistrySkillUpdateCheck>;
  /** True while a batch "check all updates" run is in progress. */
  isCheckingAllUpdates: boolean;
  /** Epoch ms of the last completed batch update check, or null. */
  lastBulkCheckAt: number | null;
  storeCategory: SkillCategory | "all";
  storeSearchQuery: string;
  selectedRegistrySlug: string | null;
  customStoreSources: SkillStoreSource[];
  selectedStoreSourceId: string;
  remoteStoreEntries: Record<
    string,
    {
      loadedAt: number;
      currentCursor?: string | null;
      cursorHistory?: Array<string | null>;
      error?: string | null;
      matchedCount?: number;
      nextCursor?: string | null;
      pageCount?: number;
      pageIndex?: number;
      pageSize?: number;
      query?: string;
      skills: RegistrySkill[];
      totalCount?: number;
    }
  >;
  pendingPluginChildDeploySkillIds: string[];

  // Actions
  loadSkills: (options?: { preferCache?: boolean }) => Promise<void>;
  selectSkill: (id: string | null) => void;
  requestPluginChildSkillDeploy: (skillIds: string[]) => void;
  consumePluginChildSkillDeployRequest: () => string[];
  createSkill: (data: CreateSkillParams) => Promise<Skill | null>;
  updateSkill: (id: string, data: UpdateSkillParams) => Promise<Skill | null>;
  syncSkillFromRepo: (id: string) => Promise<Skill | null>;
  deleteSkill: (
    id: string,
    options?: { removeCopyInstallations?: boolean },
  ) => Promise<boolean>;
  toggleFavorite: (id: string) => Promise<void>;
  scanLocalSkills: () => Promise<ScanLocalResult>;
  scanLocalPreview: (customPaths?: string[]) => Promise<ScannedSkill[]>;
  importScannedSkills: (
    skills: ScannedSkill[],
    userTagsByPath?: Record<string, string[]>,
    importMode?: "copy" | "symlink",
  ) => Promise<ScannedImportResult>;
  scanInstalledSkillSafety: (
    skillIds?: string[],
    aiConfig?: SafetyScanAIConfig,
  ) => Promise<SkillSafetyBatchSummary>;
  saveSafetyReport: (
    skillId: string,
    report: SkillSafetyReport,
  ) => Promise<void>;
  installToPlatform: (
    platform: "claude" | "cursor",
    name: string,
    mcpConfig: SkillMCPConfig | MCPServerConfig,
  ) => Promise<void>;
  uninstallFromPlatform: (
    platform: "claude" | "cursor",
    name: string,
  ) => Promise<void>;
  getPlatformStatus: (name: string) => Promise<Record<string, boolean>>;

  // View mode actions
  // 视图模式操作
  setViewMode: (mode: SkillViewMode) => void;
  setGalleryColumns: (mode: SkillGalleryColumnMode) => void;

  // Search & Filter Actions
  setSearchQuery: (query: string) => void;
  setFilterType: (filter: SkillFilterType) => void;
  filterTags: string[];
  toggleFilterTag: (tag: string) => void;
  clearFilterTags: () => void;
  setFilterAuthor: (author: string | null) => void;
  setFilterSourceKey: (key: string) => void;
  getFilteredSkills: () => Skill[];

  // Skill Store Actions
  // 技能商店操作
  setStoreView: (view: SkillStoreView) => void;
  selectProject: (projectId: string | null) => void;
  scanProjectSkills: (project: SkillProject) => Promise<ScannedSkill[]>;
  setProjectScanState: (
    projectId: string,
    state: ProjectSkillScanState,
  ) => void;
  scanAgentPlatformSkills: (
    platformId: string,
  ) => Promise<SkillPlatformScanResult>;
  setAgentScanState: (platformId: string, state: AgentSkillScanState) => void;
  getVisibleProjectScannedSkills: (
    projectId: string,
    options?: { searchQuery?: string },
  ) => ScannedSkill[];
  loadRegistry: () => Promise<void>;
  computeRegistrySkillHash: (content: string) => Promise<string>;
  getRegistrySkillUpdateStatus: (
    skill: RegistrySkill,
  ) => Promise<RegistrySkillUpdateCheck>;
  getInstalledSkillSourceUpdateStatus: (
    skillId: string,
    options?: { requestId?: string },
  ) => Promise<RegistrySkillUpdateCheck | null>;
  /** Check updates for all skills with a remote source; aggregates into state. */
  checkAllSkillUpdates: (
    onProgress?: (done: number, total: number) => void,
  ) => Promise<{
    checked: number;
    updated: number;
    upToDate: number;
    failed: number;
  }>;
  /**
   * Check updates for the skills installed from one custom store source;
   * merges results into the existing per-skill statuses.
   */
  checkSourceSkillUpdates: (sourceId: string) => Promise<{
    checked: number;
    updated: number;
    upToDate: number;
    failed: number;
  }>;
  /** Update each selected skill from its source sequentially. */
  batchUpdateSelectedSkills: (
    skillIds: string[],
    options?: SkillBatchUpdateOptions,
  ) => Promise<SkillBatchUpdateSummary>;
  /** Skill ids with a local → repository publish currently in flight. */
  repoPublishInFlight: Record<string, true>;
  /** Preview the local → repository file diff for one managed skill. */
  previewSkillRepoPublish: (
    skillId: string,
  ) => Promise<SkillRepoPublishPreview>;
  /** Commit and push the local skill directory to its GitHub source. */
  publishSkillToRepo: (
    skillId: string,
    options?: { message?: string; requestId?: string },
  ) => Promise<SkillRepoPublishResult>;
  /** Clear cached per-skill update statuses (session state). */
  clearSkillUpdateStatuses: () => void;
  updateRegistrySkill: (
    sourceId: string,
    options?: {
      overwriteLocalChanges?: boolean;
      approvedPackageFingerprint?: string;
      safetyScanMode?: SkillSafetyScanMode;
      requestId?: string;
    },
  ) => Promise<RegistrySkillUpdateResult | null>;
  updateInstalledSkillFromSource: (
    skillId: string,
    options?: {
      overwriteLocalChanges?: boolean;
      approvedPackageFingerprint?: string;
      safetyScanMode?: SkillSafetyScanMode;
      requestId?: string;
    },
  ) => Promise<RegistrySkillUpdateResult | null>;
  installRegistrySkill: (
    skill: RegistrySkill,
    options?: RegistrySkillInstallOptions,
  ) => Promise<RegistrySkillInstallResult | null>;
  installFromRegistry: (
    sourceId: string,
    options?: RegistrySkillInstallOptions,
  ) => Promise<RegistrySkillInstallResult | null>;
  uninstallRegistrySkill: (sourceId: string) => Promise<boolean>;
  setStoreCategory: (category: SkillCategory | "all") => void;
  setStoreSearchQuery: (query: string) => void;
  selectRegistrySkill: (sourceId: string | null) => void;
  selectStoreSource: (id: string) => void;
  upsertRegistrySkills: (skills: RegistrySkill[]) => void;
  /**
   * Create a custom store source. Returns the created id (or null when the
   * input was rejected). `selectAfterAdd: false` keeps the current
   * selection, e.g. when adding from the GitHub repos panel.
   */
  addCustomStoreSource: (
    name: string,
    url: string,
    type?: CustomStoreSourceType,
    options?: {
      branch?: string;
      directory?: string;
      selectAfterAdd?: boolean;
    },
  ) => string | null;
  removeCustomStoreSource: (id: string) => void;
  toggleCustomStoreSource: (id: string) => void;
  setRemoteStoreEntry: (
    sourceId: string,
    entry: {
      loadedAt: number;
      currentCursor?: string | null;
      cursorHistory?: Array<string | null>;
      error?: string | null;
      matchedCount?: number;
      nextCursor?: string | null;
      pageCount?: number;
      pageIndex?: number;
      pageSize?: number;
      query?: string;
      skills: RegistrySkill[];
      totalCount?: number;
    },
  ) => void;
  getInstalledSlugs: () => string[];
  getRecommendedSkills: () => RegistrySkill[];
  getFilteredRegistrySkills: () => {
    installed: RegistrySkill[];
    recommended: RegistrySkill[];
  };

  // Deployed tracking
  // 已分发到平台的技能名称集合
  deployedSkillNames: Set<string>;
  /** Per-skill install-status map keyed by platform id; refreshed with
   *  `deployedSkillNames` from the same batch fetch. */
  // 每个技能在各平台的安装状态明细，与 deployedSkillNames 同批刷新
  deployedPlatformsBySkillId: Record<string, Record<string, boolean>>;
  loadDeployedStatus: (options?: { force?: boolean }) => Promise<void>;
  /**
   * Install-status invalidation version. List-level install-status effects
   * key their batch fetch on skill-id membership plus this counter instead
   * of the skills array identity, so unrelated store writes (favorites,
   * tags, analysis) do not re-run the per-platform filesystem scan; a
   * platform install/uninstall completion bumps it.
   */
  skillPlatformStatusVersion: number;
  bumpSkillPlatformStatusVersion: () => void;

  // AI category analysis (session-only; never persisted)
  // AI 分类分析（会话内状态，不持久化）
  analysisProgress: SkillAnalysisProgressState;
  lastAnalysisResult: SkillAnalysisRunResult | null;
  startCategoryAnalysis: (options: {
    incremental?: boolean;
    aiConfig: SafetyScanAIConfig;
    /** Restrict to these skill ids (single-skill re-analysis). */
    skillIds?: string[];
  }) => Promise<SkillAnalysisRunResult | null>;
  cancelCategoryAnalysis: () => Promise<boolean>;
  setSkillAnalysis: (
    skillId: string,
    params: UpdateSkillAnalysisParams,
  ) => Promise<Skill | null>;
  renameAnalysisCategory: (
    fromCategory: string,
    toCategory: string,
  ) => Promise<number>;

  // Translation cache (with TTL + size limit)
  // 翻译缓存（带 TTL + 大小限制）
  translationCache: Record<string, SkillTranslationCacheEntry>;
  translateContent: (
    content: string,
    cacheKey: string,
    targetLang: string,
    options?: { forceRefresh?: boolean; sourceFingerprint?: string },
  ) => Promise<string | null>;
  getTranslationState: (
    cacheKey: string,
    sourceFingerprint?: string,
  ) => SkillTranslationLookup;
  getTranslation: (cacheKey: string) => string | null;
  clearTranslation: (cacheKey: string) => void;
}

export type SkillStoreSet = (
  partial:
    | SkillState
    | Partial<SkillState>
    | ((state: SkillState) => SkillState | Partial<SkillState>),
  replace?: false,
) => void;

export type SkillStoreGet = () => SkillState;

export type SkillLibrarySlice = Pick<
  SkillState,
  | "skills"
  | "selectedSkillId"
  | "isLoading"
  | "error"
  | "viewMode"
  | "galleryColumns"
  | "searchQuery"
  | "filterType"
  | "filterTags"
  | "filterAuthor"
  | "filterSourceKey"
  | "deployedSkillNames"
  | "deployedPlatformsBySkillId"
  | "pendingPluginChildDeploySkillIds"
  | "skillPlatformStatusVersion"
  | "bumpSkillPlatformStatusVersion"
  | "loadSkills"
  | "loadDeployedStatus"
  | "selectSkill"
  | "requestPluginChildSkillDeploy"
  | "consumePluginChildSkillDeployRequest"
  | "createSkill"
  | "updateSkill"
  | "syncSkillFromRepo"
  | "deleteSkill"
  | "scanLocalSkills"
  | "scanLocalPreview"
  | "importScannedSkills"
  | "scanInstalledSkillSafety"
  | "saveSafetyReport"
  | "installToPlatform"
  | "uninstallFromPlatform"
  | "getPlatformStatus"
  | "toggleFavorite"
  | "setViewMode"
  | "setGalleryColumns"
  | "setSearchQuery"
  | "setFilterType"
  | "toggleFilterTag"
  | "clearFilterTags"
  | "setFilterAuthor"
  | "setFilterSourceKey"
  | "getFilteredSkills"
>;

export type SkillScanSlice = Pick<
  SkillState,
  | "storeView"
  | "selectedProjectId"
  | "projectScanState"
  | "agentScanState"
  | "setStoreView"
  | "selectProject"
  | "scanProjectSkills"
  | "setProjectScanState"
  | "scanAgentPlatformSkills"
  | "setAgentScanState"
  | "getVisibleProjectScannedSkills"
>;

export type SkillAnalysisSlice = Pick<
  SkillState,
  | "analysisProgress"
  | "lastAnalysisResult"
  | "startCategoryAnalysis"
  | "cancelCategoryAnalysis"
  | "setSkillAnalysis"
  | "renameAnalysisCategory"
>;

export type SkillRegistrySlice = Pick<
  SkillState,
  | "registrySkills"
  | "isLoadingRegistry"
  | "skillUpdateStatuses"
  | "isCheckingAllUpdates"
  | "lastBulkCheckAt"
  | "storeCategory"
  | "storeSearchQuery"
  | "selectedRegistrySlug"
  | "customStoreSources"
  | "selectedStoreSourceId"
  | "remoteStoreEntries"
  | "loadRegistry"
  | "computeRegistrySkillHash"
  | "getRegistrySkillUpdateStatus"
  | "getInstalledSkillSourceUpdateStatus"
  | "checkAllSkillUpdates"
  | "checkSourceSkillUpdates"
  | "batchUpdateSelectedSkills"
  | "clearSkillUpdateStatuses"
  | "updateRegistrySkill"
  | "updateInstalledSkillFromSource"
  | "installRegistrySkill"
  | "installFromRegistry"
  | "uninstallRegistrySkill"
  | "setStoreCategory"
  | "setStoreSearchQuery"
  | "selectRegistrySkill"
  | "selectStoreSource"
  | "upsertRegistrySkills"
  | "addCustomStoreSource"
  | "removeCustomStoreSource"
  | "toggleCustomStoreSource"
  | "setRemoteStoreEntry"
  | "getInstalledSlugs"
  | "getRecommendedSkills"
  | "getFilteredRegistrySkills"
>;

export type SkillTranslationSlice = Pick<
  SkillState,
  | "translationCache"
  | "translateContent"
  | "getTranslationState"
  | "getTranslation"
  | "clearTranslation"
>;
