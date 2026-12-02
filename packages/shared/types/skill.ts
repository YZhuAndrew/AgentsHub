import type { AIProtocol } from "./ai";
import type { SkillPlatform } from "../constants/platforms";

export type SkillVisibility = "private" | "shared";

export type SkillPackageFingerprintAlgorithm =
  | "skill-package-sha256-v1"
  | "legacy-stable-text-v1";

export type SkillSourceBindingState = "bound" | "detached" | "missing-baseline";

/** Local git repo state for one library skill (skillGit channels). */
export interface SkillLibraryGitState {
  branch: string;
  headCommit: string;
  ahead: number;
  behind: number;
  dirtyCount: number;
}

export interface SkillLibraryGitFetchOutcome {
  status: "up-to-date" | "update-available" | "source-unavailable";
  behind: number;
  detail?: string;
}

/** Payload of the `skillGit:state` / `skillGit:fetch` channels. */
export interface SkillLibraryGitStatusPayload {
  skillId: string;
  state: SkillLibraryGitState | null;
  gitStatus: string;
  gitStatusCheckedAt: number;
  remoteHeadCommit: string | null;
  /** Outcome of the fetch performed by this call (fetch channel only). */
  fetch?: SkillLibraryGitFetchOutcome;
}

export type SkillLibraryFastForwardStatus =
  | "updated"
  | "up-to-date"
  | "local-changes-conflict"
  | "diverged"
  | "not-fast-forward"
  | "source-unavailable";

/** Payload of the `skillGit:ffUpdate` channel. */
export interface SkillLibraryFastForwardResult {
  status: SkillLibraryFastForwardStatus;
  /** Remote commit applied (updated) or refused (conflict/diverged). */
  commit?: string;
  detail?: string;
}

/** One skill-link-remote request (single or batch item). */
export interface SkillLibraryLinkRemoteRequest {
  skillId: string;
  url: string;
  branch?: string;
}

export interface SkillLibraryLinkRemoteItemResult {
  skillId: string;
  ok: boolean;
  branch?: string;
  errorCode?: string;
  detail?: string;
}

export interface Skill {
  id: string;
  ownerUserId?: string | null;
  visibility?: SkillVisibility;
  name: string;
  description?: string;
  instructions?: string; // System Prompt / SKILL.md content (alias for content)
  content?: string; // System Prompt / SKILL.md content
  mcp_config?: string; // JSON string (legacy, no longer used)
  protocol_type: "skill" | "mcp" | "claude-code"; // 'skill' is the default for SKILL.md
  version?: string;
  author?: string;
  source_url?: string; // GitHub URL or registry source
  source_id?: string; // Stable source identity for same-name variants
  source_label?: string; // Human-readable source label for variants
  source_branch?: string; // Source branch when imported from git-like stores
  source_directory?: string; // Source directory when imported from nested stores
  canonical_skill_path?: string; // Canonical skill path inside the source
  logical_name?: string; // Stable logical skill grouping name
  variant_key?: string; // Stable per-variant key within a logical skill
  local_repo_path?: string;
  /** Skill library projection: lifecycle state of the bound directory. */
  library_state?: string;
  /** Skill library root that owns this skill (library mode only). */
  library_root_id?: string;
  /** Skill directory path relative to its library root. */
  library_path?: string;
  /** Where the display name came from: frontmatter or directory. */
  name_source?: string;
  /** Repository unit kind: git checkout or plain directory. */
  repo_kind?: string;
  /** Repository unit path relative to the library root. */
  repo_path?: string;
  /** Last git read/fetch/ff state JSON (branch/ahead/behind/dirtyCount). */
  git_status?: string;
  /** When `git_status` was captured. */
  git_status_checked_at?: number;
  /** Recorded HEAD commit of the bound repo (manifest field, DES-SKL-016). */
  remote_head_commit?: string | null;
  /** User toggle disabling the skill within the library. */
  library_disabled?: boolean; // Absolute path to the cloned/saved local repo directory
  directory_fingerprint?: string; // Stable fingerprint of the full skill directory
  tags?: string[]; // stored as JSON string in DB, parsed array in runtime
  original_tags?: string[]; // tags at import time; user-added tags = tags - original_tags
  is_favorite: boolean;
  currentVersion?: number;
  versionTrackingEnabled?: boolean;
  created_at: number;
  updated_at: number;

  // Skill Store fields
  // 技能商店字段
  icon_url?: string; // Skill icon URL (PNG/SVG/WebP)
  icon_emoji?: string; // Emoji icon fallback
  icon_background?: string; // Icon background color (hex/rgb/css color)
  category?: SkillCategory; // Skill category
  is_builtin?: boolean; // Whether this is a built-in skill from registry
  registry_slug?: string; // Unique slug in the registry
  content_url?: string; // Remote SKILL.md URL
  installed_content_hash?: string; // Hash of the last store-installed/updated content
  installed_directory_fingerprint?: string; // Fingerprint of the last source-installed package
  fingerprint_algorithm?: SkillPackageFingerprintAlgorithm; // Algorithm for current and installed package fingerprints
  source_last_checked_at?: number; // Last source update reconciliation timestamp
  source_last_error?: string | null; // Sanitized last source update/check error
  source_binding_state?: SkillSourceBindingState; // Source binding state for reconciliation UX
  installed_version?: string; // Store version at the last install/update
  installed_at?: number; // Timestamp of initial store install
  updated_from_store_at?: number; // Timestamp of the latest store update
  prerequisites?: string[]; // Prerequisites for using this skill
  compatibility?: string[]; // Compatible platforms

  // Safety fields (persisted to DB)
  safetyReport?: SkillSafetyReport; // Latest safety scan result

  // AI category-analysis fields (persisted to DB; DB-only derived metadata,
  // never written back to SKILL.md frontmatter or canonical files)
  ai_categories?: string[]; // stored as JSON string in DB, parsed array in runtime
  ai_analysis_summary?: string | null; // One-line purpose summary produced by AI
  ai_analyzed_at?: number | null; // Timestamp of the last category analysis
  ai_analysis_content_hash?: string | null; // sha256(name+description+content) at analysis time
}

export type SkillCategory =
  | "general"
  | "office"
  | "dev"
  | "ai"
  | "data"
  | "management"
  | "deploy"
  | "design"
  | "security"
  | "meta";

export type CreateSkillParams = Omit<Skill, "id" | "created_at" | "updated_at">;
export type UpdateSkillParams = Partial<
  Omit<Skill, "id" | "created_at" | "updated_at">
>;

export interface MCPServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface SkillMCPConfig {
  servers: Record<string, MCPServerConfig>;
}

export interface SkillChatParams {
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  topK?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  stream?: boolean;
  enableThinking?: boolean;
  customParams?: Record<string, string | number | boolean>;
}

export interface SkillManifest {
  name?: string;
  description?: string;
  version?: string;
  author?: string;
  tags?: string[];
  instructions?: string;
}

export interface GitHubRepoOwner {
  login?: string;
}

export interface GitHubRepoMetadata {
  default_branch?: string;
  owner?: GitHubRepoOwner;
}

export interface GitHubTreeEntry {
  path?: string;
  type?: string;
}

export interface GitHubTreeResponse {
  tree?: GitHubTreeEntry[];
}

export interface MarketplaceReferenceEntry {
  url?: string;
  index?: string;
  manifest?: string;
}

export interface MarketplaceSkillEntry {
  slug?: string;
  id?: string;
  name?: string;
  title?: string;
  install_name?: string;
  installName?: string;
  description?: string;
  category?: SkillCategory;
  icon_url?: string;
  icon_background?: string;
  iconUrl?: string;
  icon_emoji?: string;
  iconEmoji?: string;
  author?: string;
  source_url?: string;
  sourceUrl?: string;
  repo_url?: string;
  repoUrl?: string;
  repository?: string;
  repo?: string;
  content_url?: string;
  contentUrl?: string;
  skill_url?: string;
  skillUrl?: string;
  raw_url?: string;
  rawUrl?: string;
  package_url?: string;
  packageUrl?: string;
  zip_url?: string;
  zipUrl?: string;
  download_url?: string;
  downloadUrl?: string;
  content?: string;
  tags?: string[];
  version?: string | number;
  prerequisites?: string[];
  compatibility?: string[];
  store_url?: string;
  storeUrl?: string;
  weekly_installs?: string;
  weeklyInstalls?: string;
  github_stars?: string;
  githubStars?: string;
  installed_on?: string[];
  installedOn?: string[];
  security_audits?: string[];
  securityAudits?: string[];
}

export interface MarketplaceRegistryDocument {
  skills?: MarketplaceSkillEntry[];
  marketplaces?: Array<string | MarketplaceReferenceEntry>;
  sources?: Array<string | MarketplaceReferenceEntry>;
  registries?: Array<string | MarketplaceReferenceEntry>;
}

/**
 * Registry skill definition (from built-in or remote registry)
 * 注册表技能定义（来自内置或远程注册表）
 */
export interface RegistrySkill {
  slug: string;
  name: string;
  install_name?: string;
  source_id?: string;
  /**
   * Marks a computed installed-source identity as matching-only: persistence
   * sites must never write it into the unique `skills.source_id` column,
   * because sibling skills from the same repository root derive the same
   * value. Cleared whenever a normalize step assigns a persistable identity.
   */
  source_id_ephemeral?: boolean;
  source_label?: string;
  source_branch?: string;
  source_directory?: string;
  canonical_skill_path?: string;
  directory_fingerprint?: string;
  description: string;
  category: SkillCategory;
  icon_url?: string;
  icon_background?: string;
  icon_emoji?: string;
  author: string;
  source_url: string;
  store_url?: string;
  tags: string[];
  version: string;
  content: string; // Embedded SKILL.md content
  content_url?: string; // Remote SKILL.md URL (for updates)
  package_url?: string; // Remote package archive URL (for full-directory installs)
  local_zip_path?: string; // Local .zip archive path (for local-zip installs)
  prerequisites?: string[];
  compatibility?: string[];
  weekly_installs?: string;
  github_stars?: string;
  installed_on?: string[];
  security_audits?: string[];
}

export interface SkillStoreSource {
  id: string;
  name: string;
  type:
    | "official"
    | "community"
    | "marketplace-json"
    | "git-repo"
    | "local-dir";
  url: string;
  branch?: string;
  directory?: string;
  enabled: boolean;
  order?: number;
  createdAt: number;
}

export interface SkillRegistry {
  version: string;
  updated_at: string;
  skills: RegistrySkill[];
}

/**
 * Skill version snapshot
 * Skill 版本快照
 */
export interface SkillVersion {
  id: string;
  skillId: string;
  version: number;
  content?: string;
  filesSnapshot?: SkillFileSnapshot[];
  note?: string;
  createdAt: string;
}

/**
 * Skill file snapshot (for multi-file skills)
 * Skill 文件快照（用于多文件 skill）
 */
export interface SkillFileSnapshot {
  relativePath: string;
  content: string;
}

/**
 * Local repo file entry from the main process
 * 主进程返回的本地仓库文件条目
 */
export interface SkillLocalFileEntry {
  path: string;
  content: string;
  isDirectory: boolean;
  /** Digest of the main-process source used for optimistic concurrency. */
  revision?: string;
  /** True when sensitive values were replaced before crossing IPC. */
  redacted?: boolean;
  mimeType?: string;
  encoding?: "text" | "data-url" | "placeholder";
  previewKind?: "image" | "audio" | "video" | "pdf";
}

export interface SkillLocalFileBufferEntry {
  path: string;
  data: Uint8Array;
}

/**
 * Local repo file tree entry metadata.
 * 本地仓库文件树元数据。
 */
export interface SkillLocalFileTreeEntry {
  path: string;
  isDirectory: boolean;
  size?: number;
}

export type SkillInstallMode = "copy" | "symlink";

/**
 * A deployment target that was modified outside of AgentsHub deploys.
 * Presence of this payload means the install was NOT performed; the renderer
 * must confirm with the user before retrying with `overwriteDirtyTarget`.
 */
export interface SkillDeployDirtyTargetInfo {
  targetPath: string;
  targetFingerprint?: string;
  canonicalFingerprint?: string;
}

export interface SkillPlatformInstallOverwriteOptions {
  overwriteDirtyTarget?: boolean;
}

export interface SkillPlatformInstallResult {
  requestedMode: SkillInstallMode;
  effectiveMode: SkillInstallMode;
  fallbackReason?: string;
  dirtyTarget?: SkillDeployDirtyTargetInfo;
  /** Set when the distribution gate requires a high-risk review first. */
  reviewRequired?: SkillDistributionReviewRequest;
  /** Copy-install warnings: escaping/dangling symlinks were skipped. */
  symlinkWarnings?: string[];
}

export interface SkillPlatformInstallStatus {
  installed: boolean;
  mode?: SkillInstallMode;
}

export type SkillPlatformInstallStatusMap = Record<
  string,
  SkillPlatformInstallStatus
>;

export interface SkillDeleteOptions {
  /**
   * Symlink distributions are always removed because they point back to the
   * AgentsHub-managed source. Copy distributions can be preserved as detached
   * snapshots when this is false.
   */
  removeCopyInstallations?: boolean;
}

export interface SkillLocalPathStatus {
  exists: boolean;
  mode?: SkillInstallMode;
}

export type SkillSourceUpdateStatus =
  | "no-source"
  | "source-unavailable"
  | "baseline-missing"
  | "up-to-date"
  | "update-available"
  | "local-modified"
  | "conflict";

export type SkillSourceMode =
  | "managed-copy"
  | "local-linked"
  | "content-url"
  | "remote-store"
  | "remote-git"
  | "remote-zip"
  | "no-source";

export interface SkillSourceSnapshot {
  contentHash?: string;
  directoryFingerprint?: string;
  version?: string;
  fingerprintAlgorithm: SkillPackageFingerprintAlgorithm;
  resolvedAt: number;
}

export interface SkillSourceStaleTarget {
  targetType: "project" | "agent";
  targetId: string;
  installMode: "copy" | "symlink" | "external";
  currentFingerprint?: string;
  expectedFingerprint?: string;
}

export interface SkillSourceUpdateCheck {
  status: SkillSourceUpdateStatus;
  skillId: string;
  sourceIdentity?: string;
  local?: SkillSourceSnapshot;
  baseline?: SkillSourceSnapshot;
  remote?: SkillSourceSnapshot;
  localModified: boolean;
  remoteChanged: boolean;
  shouldInitializeBaseline: boolean;
  hasStaleTargets: boolean;
  staleTargets?: SkillSourceStaleTarget[];
}

/**
 * Scanned local skill (not yet imported)
 * 扫描到的本地技能（尚未导入）
 */
/**
 * Result of a `scanLocal()` batch import operation.
 * Includes count of imported skills and names of skills that were
 * skipped due to name collisions with already-installed skills.
 */
export interface ScanLocalResult {
  imported: number;
  skipped: string[];
}

export interface SkillProject {
  id: string;
  name: string;
  rootPath: string;
  scanPaths: string[];
  deployTargets?: string[];
  createdAt: number;
  updatedAt: number;
  lastScannedAt?: number;
}

export type SkillSafetySeverity = "info" | "warn" | "high";

export type SkillSafetyLevel = "safe" | "warn" | "high-risk" | "blocked";

export interface SkillSafetyFinding {
  code: string;
  severity: SkillSafetySeverity;
  title: string;
  detail: string;
  filePath?: string;
  evidence?: string;
}

export interface SkillSafetyReport {
  level: SkillSafetyLevel;
  summary: string;
  findings: SkillSafetyFinding[];
  recommendedAction: "allow" | "review" | "block";
  scannedAt: number;
  checkedFileCount: number;
  /** Active model scan or mandatory local package preflight. */
  scanMethod: "ai" | "preflight";
  /**
   * Numeric safety score 0-100 (higher = safer).
   * blocked=0-10, high-risk=20-40, warn=50-70, safe=80-100
   */
  score?: number;
}

export interface SkillUpdateSafetyReview {
  report: SkillSafetyReport;
  packageFingerprint: string;
  sourceKey: string;
}

export type SkillSafetyScanMode = "enabled" | "disabled";

/** Fingerprint-pinned authorization for a registry package installation. */
export interface RegistrySkillInstallOptions {
  approvedPackageFingerprint?: string;
  safetyScanMode?: SkillSafetyScanMode;
}

export type SkillPackageOperationKind = "install" | "update";

export type SkillPackageOperationPhase =
  | "validation"
  | "resolving"
  | "staging"
  | "scanning"
  | "applying"
  | "finalizing"
  | "rollback";

export type SkillPackageOperationFailureCode =
  | "SOURCE_UNAVAILABLE"
  | "INVALID_PACKAGE"
  | "SAFETY_BLOCKED"
  | "DUPLICATE_SOURCE"
  | "CONFLICT"
  | "STAGING_FAILED"
  | "PACKAGE_APPLY_FAILED"
  | "DATABASE_FINALIZE_FAILED"
  | "ROLLBACK_INCOMPLETE"
  | "OPERATION_IN_PROGRESS";

export interface SkillPackageOperationFailure {
  code: SkillPackageOperationFailureCode;
  phase: SkillPackageOperationPhase;
  summary: string;
  sourceLabel?: string;
}

export interface SkillPackageFileInput {
  path: string;
  content: string;
}

export type SkillPackageOperationSource =
  | {
      kind: "remote-git";
      repoUrl: string;
      branch?: string;
      directory?: string;
      skillName?: string;
    }
  | { kind: "remote-zip"; zipUrl: string }
  | { kind: "content"; sourceUrl: string; content: string }
  | { kind: "local-directory"; directory: string }
  | { kind: "local-zip"; filePath: string }
  | {
      kind: "files";
      sourceUrl: string;
      files: SkillPackageFileInput[];
    };

export interface SkillPackageOperationRequest {
  operation: SkillPackageOperationKind;
  skillId?: string;
  registrySkill: RegistrySkill;
  source: SkillPackageOperationSource;
  content: string;
  markAsBuiltin?: boolean;
  note?: string;
  safetyScan?: {
    mode?: SkillSafetyScanMode;
    aiConfig?: SafetyScanAIConfig;
  };
  approvedPackageFingerprint?: string;
  /**
   * Optional client-generated correlation id. When present, the main process
   * emits progress events keyed by this id so the renderer can show detailed
   * install progress. Absent on legacy callers; progress reporting degrades to
   * a no-op.
   */
  requestId?: string;
}

/**
 * Progress detail emitted by the main process during a Skill Git import
 * (scan or install). Carried over the dedicated progress IPC channels and
 * correlated by `requestId`. Non-durable UI state; never persisted.
   */
export interface SkillImportProgressDetail {
  /** Which top-level flow the progress belongs to. */
  kind: "scan" | "install";
  /** Lifecycle phase, reusing the package-operation phase vocabulary. */
  phase: SkillPackageOperationPhase;
  /** Short English label / structured hint the renderer maps to i18n. */
  message: string;
  /** Batch position (1-based) of the current skill, when importing many. */
  index?: number;
  /** Total skills in the batch, when importing many. */
  total?: number;
  /** Name of the skill currently being processed. */
  skillName?: string;
  /** Live git clone object-transfer percentage in the range 0–100. */
  clonePercent?: number;
  /** Client-generated correlation id matching the originating request. */
  requestId: string;
}

export type SkillPackageOperationResult =
  | {
      status: "completed";
      operation: SkillPackageOperationKind;
      skill: Skill;
    }
  | {
      status: "review-required";
      operation: SkillPackageOperationKind;
      review: SkillUpdateSafetyReview;
    }
  | {
      status: "blocked";
      operation: SkillPackageOperationKind;
      report: SkillSafetyReport;
      failure: SkillPackageOperationFailure;
    }
  | {
      status: "conflict";
      operation: SkillPackageOperationKind;
      failure: SkillPackageOperationFailure;
    }
  | {
      status: "source-unavailable";
      operation: SkillPackageOperationKind;
      failure: SkillPackageOperationFailure;
    }
  | {
      status: "cancelled";
      operation: SkillPackageOperationKind;
    }
  | {
      status: "failed";
      operation: SkillPackageOperationKind;
      failure: SkillPackageOperationFailure;
    };

/** Expected registry install outcomes. Review is resumable, not a failure. */
export type RegistrySkillInstallResult =
  | { status: "installed"; skill: Skill }
  | {
      status: "safety-review-required";
      review: SkillUpdateSafetyReview;
    };

export type SkillPackageSnapshotScope = "package" | "skill-md";

export interface SkillPackageSnapshotFile {
  path: string;
  sizeBytes: number;
  contentHash: string;
  kind: "text" | "binary";
  content?: string;
  contentTruncated?: boolean;
}

export interface SkillPackageSnapshot {
  content: string;
  directoryFingerprint: string;
  /** Repository-relative directory resolved by a remote Git package lookup. */
  resolvedDirectory?: string;
  /** Legacy snapshot producers may omit these additive preview fields. */
  scope?: SkillPackageSnapshotScope;
  files?: SkillPackageSnapshotFile[];
}

/**
 * Minimal AI model config passed from renderer to main process
 * for AI-powered safety scanning.
 */
export interface SafetyScanAIConfig {
  provider: string;
  apiProtocol: AIProtocol;
  apiKey: string;
  apiUrl: string;
  model: string;
}

/** Options for a skill category-analysis run. */
export interface SkillAnalysisRunOptions {
  /** AI model config for classification. Required. */
  aiConfig: SafetyScanAIConfig;
  /**
   * When true, skip skills whose stored `ai_analysis_content_hash` still
   * matches the current content hash. Defaults to false (full re-analysis).
   */
  incremental?: boolean;
  /**
   * Restrict the run to these skill ids (e.g. single-skill re-analysis from
   * the detail page). Explicitly requested skills always re-analyze even in
   * incremental mode. Unknown ids are ignored.
   */
  skillIds?: string[];
  /** Client-generated correlation id for progress events. */
  requestId: string;
}

/**
 * Progress detail emitted by the main process during a skill category
 * analysis run. Carried over the dedicated progress IPC channel and
 * correlated by `requestId`. Non-durable UI state; never persisted.
 */
export interface SkillAnalysisProgressDetail {
  /** Lifecycle phase of the analysis run. */
  phase: "preparing" | "analyzing" | "completed" | "cancelled" | "failed";
  /** Batch position (1-based) of the batch being processed. */
  index?: number;
  /** Total batches planned for this run. */
  total?: number;
  /** Names of the skills in the batch currently being processed. */
  skillNames?: string[];
  /** Client-generated correlation id matching the originating request. */
  requestId: string;
}

/** Outcome of a completed skill category-analysis run. */
export interface SkillAnalysisRunResult {
  /** Skill ids whose analysis was written in this run. */
  analyzedSkillIds: string[];
  /** Skill ids that were skipped because content was unchanged. */
  skippedSkillIds: string[];
  /** Per-skill failures: skill id plus a sanitized error message. */
  failed: Array<{ skillId: string; message: string }>;
  /** True when the run was cancelled before processing every batch. */
  cancelled: boolean;
}

/** Manual per-skill analysis edit coming from the index view. */
export interface UpdateSkillAnalysisParams {
  /** Normalized category names; empty array clears the categories. */
  aiCategories: string[];
  /** Optional manual summary override; null clears it. */
  aiSummary?: string | null;
}

// ==================== Skill Workflows ====================
// ==================== 技能工作流 ====================

/**
 * One step of a skill workflow. `skillName` is a creation-time snapshot so
 * the chain stays readable and exportable after the referenced skill is
 * deleted (the FK sets `skillId` to null in that case).
 */
export interface SkillWorkflowStep {
  id: string;
  workflowId: string;
  skillId: string | null;
  skillName: string;
  position: number;
  /** Input/output convention for this step, authored by the user. */
  note?: string | null;
  createdAt: number;
}

export interface SkillWorkflow {
  id: string;
  name: string;
  description?: string | null;
  iconEmoji?: string | null;
  sortOrder: number;
  steps: SkillWorkflowStep[];
  created_at: number;
  updated_at: number | null;
}

export interface CreateWorkflowParams {
  name: string;
  description?: string | null;
  iconEmoji?: string | null;
  sortOrder?: number;
}

export interface UpdateWorkflowParams {
  name?: string;
  description?: string | null;
  iconEmoji?: string | null;
  sortOrder?: number;
}

/** A step payload as submitted by the editor; positions are assigned in order. */
export interface WorkflowStepInput {
  /** Referenced skill id; null only when the step is intentionally skill-less. */
  skillId: string | null;
  /** Snapshot name; required, falls back to the referenced skill's name. */
  skillName: string;
  note?: string | null;
}

export interface SaveWorkflowStepsParams {
  steps: WorkflowStepInput[];
}

export interface SkillSafetyScanInput {
  name?: string;
  content?: string;
  sourceUrl?: string;
  contentUrl?: string;
  localRepoPath?: string;
  securityAudits?: string[];
  /** AI model config for safety scanning. Required for active safety scans. */
  aiConfig?: SafetyScanAIConfig;
  /** Install/update flows may retain the mandatory local preflight if AI is unavailable. */
  fallbackToPreflight?: boolean;
}

export interface ScannedSkill {
  name: string;
  description: string;
  version?: string;
  author: string;
  tags: string[];
  instructions: string;
  directory_fingerprint?: string;
  /** Absolute path to the SKILL.md file; used for dedup and installed-check */
  filePath: string;
  /** Parent directory of the SKILL.md file (skill folder path) */
  localPath: string;
  /** How the skill folder is present in the scanned directory. */
  installMode?: SkillInstallMode;
  /** Resolved source directory when localPath is a symlink. */
  symlinkTargetPath?: string;
  /** True when the symlink target points into AgentsHub-managed skill storage. */
  isAgentsHubManagedLink?: boolean;
  platforms: string[];
  safetyReport?: SkillSafetyReport;
  /**
   * True when another scanned skill at a different path shares the same
   * name (case-insensitive).  Batch import will fail for all but the first
   * of such duplicates, so the UI should warn the user.
   */
  nameConflict?: boolean;
}

export interface AgentScannedSkill extends ScannedSkill {
  /** How the skill folder is present in the agent/platform skills directory. */
  installMode: SkillInstallMode;
  /** True when this skill is built into the owning agent platform itself. */
  isPlatformBuiltin?: boolean;
  /** True when the Agent only discovers this compatible shared location. */
  isReadOnlyDiscovery?: boolean;
  /**
   * Absolute path to the concrete platform skill folder that should be removed
   * when uninstalling this agent-local skill.
   */
  platformSkillPath: string;
}

export interface SkillPlatformScanResult {
  platform: SkillPlatform;
  skillsDir: string;
  scannedSkills: AgentScannedSkill[];
}

/** File-level change of a repo publish preview, relative to the remote HEAD. */
export type SkillRepoPublishFileChangeStatus = "added" | "modified" | "deleted";

export interface SkillRepoPublishFileChange {
  /** Repo-subtree-relative path using forward slashes. */
  path: string;
  status: SkillRepoPublishFileChangeStatus;
}

/** Request a diff preview of publishing a local skill back to its Git source. */
export interface SkillRepoPublishPreviewRequest {
  skillId: string;
}

/** Result of a repo publish preview. Never mutates local or remote state. */
export interface SkillRepoPublishPreview {
  skillId: string;
  /** Canonical https repository URL the skill would be pushed to. */
  repositoryUrl: string;
  /** Branch the publish commit would land on. */
  branch: string;
  /** Repo-relative directory mirrored from the local skill directory. */
  directory: string;
  /** Remote HEAD sha the diff was computed against. */
  baseCommitSha: string;
  /** True when the local directory matches the remote subtree exactly. */
  upToDate: boolean;
  changes: SkillRepoPublishFileChange[];
}

/** Request to commit and push the local skill directory to its Git source. */
export interface SkillRepoPublishRequest {
  skillId: string;
  /** Commit message; a skill-name-based default is used when omitted. */
  message?: string;
  /**
   * Optional client-generated correlation id. When present, the main process
   * emits `skill:repoPublish:progress` events keyed by this id.
   */
  requestId?: string;
}

/** Result of a repo publish push attempt. */
export interface SkillRepoPublishResult {
  skillId: string;
  /** New commit sha; when `pushed` is false this is the unchanged base sha. */
  commitSha: string;
  branch: string;
  /** False when the local directory already matched the remote subtree. */
  pushed: boolean;
}

/** Progress detail emitted on `skill:repoPublish:progress`, keyed by requestId. */
export interface SkillRepoPublishProgressDetail {
  phase: "cloning" | "comparing" | "committing" | "pushing";
  message: string;
  /** Live git clone object-transfer percentage in the range 0–100. */
  clonePercent?: number;
  requestId: string;
}

/** An external editor detected on the user's machine. */
export interface ExternalEditorInfo {
  /** Stable catalog id (e.g. "vscode", "zed", "typora"). */
  id: string;
  /** Display name shown in the picker (localized catalog name, not i18n). */
  name: string;
}

/** Request to open one file with an external editor and start watching it. */
export interface SkillOpenWithExternalEditorRequest {
  /** Catalog id from `listExternalEditors`; mutually exclusive with appPath. */
  editorId?: string;
  /** Absolute path to an application bundle chosen via the system dialog. */
  appPath?: string;
  /** Absolute path of the file to open; must exist and be a file. */
  filePath: string;
}

/** Result of opening a file with an external editor. */
export interface SkillOpenWithExternalEditorResult {
  opened: boolean;
  /** Absolute path whose watch session was established. */
  watchPath: string;
}

/** Event payload emitted when an externally opened file changes on disk. */
export interface SkillExternalEditorFileChangedEvent {
  /** Absolute path of the changed file. */
  path: string;
}

/** A user-configured skill library directory root. */
export interface SkillLibraryRoot {
  /** Stable `lib_`-prefixed identifier, independent of the path. */
  id: string;
  /** Absolute or `~`-expanded directory path chosen by the user. */
  path: string;
  /** Optional display label overriding the directory name. */
  label?: string;
  /** ISO timestamp of when the root was added. */
  addedAt: string;
}

/** Where a discovered skill's display name came from. */
export type SkillNameSource = "frontmatter" | "directory";

/** Whether the skill's repository unit is a git checkout or a plain directory. */
export type SkillLibraryRepoKind = "git" | "plain";

/** One skill directory discovered under a skill library root. */
export interface SkillLibraryEntry {
  /** Skill library root that contains this entry. */
  rootId: string;
  /** Path relative to the root, `/`-separated, ending at the skill directory. */
  libraryPath: string;
  /** Repository unit path relative to the root (`repo` or `repo/sub`). */
  repoPath: string;
  /** Directory name of the repository unit. */
  repoName: string;
  name: string;
  nameSource: SkillNameSource;
  description: string;
  version: string;
  author: string;
  repoKind: SkillLibraryRepoKind;
  /** Remote URL from `.git/config` when the repo unit is a git checkout. */
  sourceUrl?: string;
  /** Current branch from `.git/HEAD` when the repo unit is a git checkout. */
  sourceBranch?: string;
  /** Byte size of the entry's `SKILL.md`. */
  skillMdBytes: number;
  /** mtime in ms of the entry's `SKILL.md`. */
  skillMdMtimeMs: number;
}

/** A root-level entry under a skill library root that cannot be a skill unit. */
export interface SkillLibraryUnrecognizedEntry {
  rootId: string;
  libraryPath: string;
  reason: "not-a-directory" | "symbolic-link";
}

/** A directory containing a `SKILL.md` whose frontmatter failed to parse. */
export interface SkillLibraryUnparsedEntry {
  rootId: string;
  libraryPath: string;
  reason: string;
}

/** Per-root outcome of one discovery pass. */
export interface SkillLibraryRootScanStatus {
  rootId: string;
  path: string;
  status: "ok" | "unavailable";
  entryCount: number;
}

/** Result of one full skill library discovery pass. */
export interface SkillLibraryScanResult {
  scannedAt: number;
  durationMs: number;
  roots: SkillLibraryRootScanStatus[];
  entries: SkillLibraryEntry[];
  unrecognized: SkillLibraryUnrecognizedEntry[];
  unparsable: SkillLibraryUnparsedEntry[];
}

/** Lifecycle of the one-time managed-skill migration into the library. */
export type SkillLibraryMigrationState =
  | "not-started"
  | "running"
  | "completed";

/** Compact renderer-facing outcome of one skill library rescan. */
export interface SkillLibraryRescanSummary {
  scannedAt: number;
  durationMs: number;
  counts: {
    entries: number;
    created: number;
    moved: number;
    markedMissing: number;
    markedUnavailable: number;
    ambiguous: number;
    unrecognized: number;
    unparsable: number;
  };
  byRoot: SkillLibraryRootScanStatus[];
}

/** Discriminated outcome for skill library IPC operations. */
export type SkillLibraryOperationResult =
  | { ok: true; roots: SkillLibraryRoot[]; summary?: SkillLibraryRescanSummary }
  | { ok: false; errorCode: string; detail: string };

/** Guard result deciding whether a skill may be installed to a platform. */
export type SkillDistributionGuardResult =
  | { action: "allow"; fingerprint: string; scannedNow: boolean }
  | {
      action: "review";
      fingerprint: string;
      level: SkillSafetyLevel;
      summary: string;
      findings: SkillSafetyFinding[];
      scannedAt: number;
      reason: "unapproved" | "approval-stale";
    }
  | {
      action: "block";
      fingerprint: string;
      level: "blocked";
      summary: string;
      findings: SkillSafetyFinding[];
      scannedAt: number;
    };

/** Review request raised by the distribution gate for high-risk content. */
export interface SkillDistributionReviewRequest {
  skillId: string;
  skillName: string;
  platformId: string;
  /** Install mode of the attempt that raised the review. */
  mode?: SkillInstallMode;
  fingerprint: string;
  level: SkillSafetyLevel;
  summary: string;
  findings: SkillSafetyFinding[];
  scannedAt: number;
}
