import { ipcRenderer } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import type {
  SkillPackageSnapshot,
  CreateSkillParams,
  MCPServerConfig,
  SkillPlatformInstallResult,
  SkillPlatformInstallOverwriteOptions,
  SkillPlatformInstallStatusMap,
  SkillSafetyReport,
  SkillSafetyScanInput,
  SkillFileSnapshot,
  SkillPlatformScanResult,
  SkillImportProgressDetail,
  ExternalEditorInfo,
  SkillExternalEditorFileChangedEvent,
  SkillOpenWithExternalEditorRequest,
  SkillOpenWithExternalEditorResult,
  SkillPackageOperationRequest,
  SkillPackageOperationResult,
  SkillRepoPublishPreview,
  SkillRepoPublishPreviewRequest,
  SkillRepoPublishProgressDetail,
  SkillRepoPublishRequest,
  SkillRepoPublishResult,
  SkillLocalFileEntry,
  SkillLocalFileTreeEntry,
  SkillLocalPathStatus,
  SkillAnalysisProgressDetail,
  SkillAnalysisRunOptions,
  SkillAnalysisRunResult,
  UpdateSkillAnalysisParams,
  Skill,
  SkillLibraryFastForwardResult,
  SkillLibraryGitStatusPayload,
  SkillLibraryLinkRemoteItemResult,
  SkillLibraryOperationResult,
  SkillLibraryRescanSummary,
  SkillMCPConfig,
  SkillVersion,
  UpdateSkillParams,
} from "@agentshub/shared/types";

/** Generate a client-side correlation id for progress events. */
function generateSkillRequestId(): string {
  return `skill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Most recent scan requestId, so the renderer can correlate scan progress. */
let lastSkillScanRequestId: string | null = null;

export const skillApi = {
  library: {
    getRoots: (): Promise<SkillLibraryOperationResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_GET_ROOTS),
    addRoot: (path: string): Promise<SkillLibraryOperationResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT, path),
    removeRoot: (rootId: string): Promise<SkillLibraryOperationResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_REMOVE_ROOT, rootId),
    setDefaultRoot: (rootId: string): Promise<SkillLibraryOperationResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_SET_DEFAULT_ROOT, rootId),
    rescan: (): Promise<
      SkillLibraryOperationResult & { summary?: SkillLibraryRescanSummary }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_RESCAN),
    focusRefresh: (): Promise<
      SkillLibraryOperationResult & { summary?: SkillLibraryRescanSummary }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_FOCUS_REFRESH),
    migrationStatus: (): Promise<
      | {
          ok: true;
          status?: {
            journalStatus: "in-progress" | "completed" | null;
            migrationState: string | null;
            libraryActive: boolean;
            canResume: boolean;
            pendingBundles: number;
            pendingBytes: number;
            roots: Array<{ id: string; name: string; path: string }>;
          };
        }
      | { ok: false; errorCode: string; detail: string }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_MIGRATION_STATUS),
    migrate: (
      targetRootId: string,
    ): Promise<
      | {
          ok: true;
          result?: {
            status: string;
            migrated: number;
            bound: number;
            conflicted: number;
            total: number;
            conflicts?: Array<{
              skillId: string;
              name: string;
              targetPath: string;
            }>;
          };
        }
      | { ok: false; errorCode: string; detail: string }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_MIGRATE, { targetRootId }),
    previewMove: (
      request: { skillId: string; targetRootId: string },
    ): Promise<
      | {
          ok: true;
          preview?: {
            unitPath: string;
            targetPath: string;
            affectedSkillIds: string[];
            affectedSkillNames: string[];
          };
        }
      | { ok: false; errorCode: string; detail: string }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_PREVIEW_MOVE, request),
    move: (
      request: { skillId: string; targetRootId: string },
    ): Promise<
      | {
          ok: true;
          result?: {
            status: string;
            unitPath: string;
            targetPath: string;
            affectedSkillIds: string[];
          };
        }
      | { ok: false; errorCode: string; detail: string }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_MOVE, request),
    reclone: (
      request: { skillId: string; targetRootId: string },
    ): Promise<
      | {
          ok: true;
          result?: {
            status: string;
            skillId: string;
            rootId?: string;
            repoName?: string;
            libraryPath?: string;
          };
        }
      | { ok: false; errorCode: string; detail: string }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIBRARY_RECLONE, request),
    gitState: (skillId: string): Promise<SkillLibraryGitStatusPayload | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_GIT_STATE, skillId),
    gitFetch: (skillId: string): Promise<SkillLibraryGitStatusPayload | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_GIT_FETCH, skillId),
    gitFastForward: (
      skillId: string,
    ): Promise<SkillLibraryFastForwardResult | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_GIT_FF_UPDATE, skillId),
    linkRemote: (request: {
      skillId: string;
      url: string;
      branch?: string;
    }): Promise<SkillLibraryLinkRemoteItemResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILL_GIT_LINK_REMOTE, request),
    linkRemoteBatch: (
      requests: Array<{ skillId: string; url: string; branch?: string }>,
    ): Promise<
      SkillLibraryOperationResult & {
        results?: SkillLibraryLinkRemoteItemResult[];
      }
    > => ipcRenderer.invoke(IPC_CHANNELS.SKILL_GIT_LINK_REMOTE_BATCH, requests),
  },
  create: (
    data: CreateSkillParams,
    options?: { skipInitialVersion?: boolean },
  ) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_CREATE, data, options),
  get: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET, id),
  getAll: () => ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET_ALL),
  update: (id: string, data: UpdateSkillParams) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_UPDATE, id, data),
  delete: (id: string, options?: { removeCopyInstallations?: boolean }) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_DELETE, id, options),
  scanLocal: () => ipcRenderer.invoke(IPC_CHANNELS.SKILL_SCAN_LOCAL),
  scanLocalPreview: (
    customPaths?: string[],
    aiConfig?: SkillSafetyScanInput["aiConfig"],
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_SCAN_LOCAL_PREVIEW,
      customPaths,
      aiConfig,
    ),
  scanSafety: (input: SkillSafetyScanInput): Promise<SkillSafetyReport> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_SCAN_SAFETY, input),
  saveSafetyReport: (
    skillId: string,
    report: SkillSafetyReport,
  ): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_SAVE_SAFETY_REPORT, skillId, report),
  analyzeCategories: (
    options: Omit<SkillAnalysisRunOptions, "requestId"> & {
      requestId?: string;
    },
  ): Promise<SkillAnalysisRunResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES, {
      ...options,
      requestId: options.requestId || generateSkillRequestId(),
    }),
  cancelCategoryAnalysis: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES_CANCEL),
  setSkillAnalysis: (
    skillId: string,
    params: UpdateSkillAnalysisParams,
  ): Promise<Skill | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_SET_SKILL_ANALYSIS, skillId, params),
  renameAnalysisCategory: (
    fromCategory: string,
    toCategory: string,
  ): Promise<{ renamed: number }> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_RENAME_ANALYSIS_CATEGORY,
      fromCategory,
      toCategory,
    ),
  onAnalysisCategoriesProgress: (
    listener: (progress: SkillAnalysisProgressDetail) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      progress: SkillAnalysisProgressDetail,
    ) => listener(progress);
    ipcRenderer.on(IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES_PROGRESS, handler);
    return () =>
      ipcRenderer.removeListener(
        IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES_PROGRESS,
        handler,
      );
  },
  installToPlatform: (
    platform: "claude" | "cursor",
    name: string,
    mcpConfig: SkillMCPConfig | MCPServerConfig,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_INSTALL_TO_PLATFORM,
      platform,
      name,
      mcpConfig,
    ),
  uninstallFromPlatform: (platform: "claude" | "cursor", name: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_UNINSTALL_FROM_PLATFORM,
      platform,
      name,
    ),
  getPlatformStatus: (name: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET_PLATFORM_STATUS, name),
  export: (id: string, format: "skillmd" | "json") =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_EXPORT, id, format),
  exportZip: (id: string): Promise<{ fileName: string; base64: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_EXPORT_ZIP, id),
  import: (jsonContent: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_IMPORT, jsonContent),
  getSupportedPlatforms: () =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET_SUPPORTED_PLATFORMS),
  detectPlatforms: () =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_DETECT_PLATFORMS),
  scanPlatformSkills: (platformId: string): Promise<SkillPlatformScanResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_SCAN_PLATFORM_SKILLS, platformId),
  uninstallPlatformSkill: (
    platformId: string,
    platformSkillPath: string,
  ): Promise<void> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_UNINSTALL_PLATFORM_SKILL,
      platformId,
      platformSkillPath,
    ),
  installMd: (
    skillId: string,
    skillMdContent: string,
    platformId: string,
    options?: SkillPlatformInstallOverwriteOptions,
  ): Promise<SkillPlatformInstallResult> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_INSTALL_MD,
      skillId,
      skillMdContent,
      platformId,
      options,
    ),
  uninstallMd: (skillId: string, platformId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_UNINSTALL_MD, skillId, platformId),
  getMdInstallStatus: (skillId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET_MD_INSTALL_STATUS, skillId),
  getMdInstallStatusBatch: (skillIds: string[]) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_GET_MD_INSTALL_STATUS_BATCH,
      skillIds,
    ),
  getMdInstallStatusDetails: (
    skillId: string,
  ): Promise<SkillPlatformInstallStatusMap> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_GET_MD_INSTALL_STATUS_DETAILS,
      skillId,
    ),
  installMdSymlink: (
    skillId: string,
    skillMdContent: string,
    platformId: string,
    options?: SkillPlatformInstallOverwriteOptions,
  ): Promise<SkillPlatformInstallResult> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_INSTALL_MD_SYMLINK,
      skillId,
      skillMdContent,
      platformId,
      options,
    ),
  fetchRemoteContent: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_FETCH_REMOTE_CONTENT, url),
  fetchRemoteContentBytes: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_FETCH_REMOTE_CONTENT_BYTES, url),
  scanRemoteGithub: (
    repoUrl: string,
    registrySkills: unknown[],
    branch?: string,
    directory?: string,
  ) => {
    const requestId = generateSkillRequestId();
    lastSkillScanRequestId = requestId;
    return ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_SCAN_REMOTE_GITHUB,
      repoUrl,
      registrySkills,
      branch,
      directory,
      requestId,
    );
  },
  lastScanRequestId: () => lastSkillScanRequestId,
  onScanRemoteProgress: (
    listener: (progress: SkillImportProgressDetail) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      progress: SkillImportProgressDetail,
    ) => listener(progress);
    ipcRenderer.on(IPC_CHANNELS.SKILL_SCAN_REMOTE_PROGRESS, handler);
    return () =>
      ipcRenderer.removeListener(
        IPC_CHANNELS.SKILL_SCAN_REMOTE_PROGRESS,
        handler,
      );
  },
  listRemoteBranches: (repoUrl: string): Promise<string[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIST_REMOTE_BRANCHES, repoUrl),
  saveToRepo: (skillId: string, sourceDir: string, mode?: "copy" | "symlink") =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_SAVE_TO_REPO,
      skillId,
      sourceDir,
      mode,
    ),
  runPackageOperation: (
    request: SkillPackageOperationRequest,
  ): Promise<SkillPackageOperationResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_RUN_PACKAGE_OPERATION, {
      ...request,
      requestId: request.requestId ?? generateSkillRequestId(),
    }),
  onPackageOperationProgress: (
    listener: (progress: SkillImportProgressDetail) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      progress: SkillImportProgressDetail,
    ) => listener(progress);
    ipcRenderer.on(IPC_CHANNELS.SKILL_PACKAGE_OPERATION_PROGRESS, handler);
    return () =>
      ipcRenderer.removeListener(
        IPC_CHANNELS.SKILL_PACKAGE_OPERATION_PROGRESS,
        handler,
      );
  },
  getRemoteZipPackageSnapshot: (options: {
    zipUrl: string;
  }): Promise<SkillPackageSnapshot> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_GET_REMOTE_ZIP_PACKAGE_SNAPSHOT,
      options,
    ),
  getLocalZipPackageSnapshot: (options: {
    filePath: string;
  }): Promise<SkillPackageSnapshot> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_GET_LOCAL_ZIP_PACKAGE_SNAPSHOT,
      options,
    ),
  getLocalPackageFingerprint: (localPath: string): Promise<string> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_FINGERPRINT,
      localPath,
    ),
  getLocalPackageSnapshot: (localPath: string): Promise<SkillPackageSnapshot> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_SNAPSHOT,
      localPath,
    ),
  listLocalFiles: (skillId: string): Promise<SkillLocalFileTreeEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIST_LOCAL_FILES, skillId),
  readLocalFile: (
    skillId: string,
    relativePath: string,
  ): Promise<SkillLocalFileEntry | null> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_READ_LOCAL_FILE,
      skillId,
      relativePath,
    ),
  readLocalFiles: (skillId: string): Promise<SkillLocalFileEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_READ_LOCAL_FILES, skillId),
  renameLocalPath: (
    skillId: string,
    oldRelativePath: string,
    newRelativePath: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_RENAME_LOCAL_PATH,
      skillId,
      oldRelativePath,
      newRelativePath,
    ),
  writeLocalFile: (
    skillId: string,
    relativePath: string,
    content: string,
    options?: { skipVersionSnapshot?: boolean },
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_WRITE_LOCAL_FILE,
      skillId,
      relativePath,
      content,
      options,
    ),
  deleteLocalFile: (skillId: string, relativePath: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_DELETE_LOCAL_FILE,
      skillId,
      relativePath,
    ),
  deleteLocalFileByPath: (localPath: string, relativePath: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_DELETE_LOCAL_FILE_BY_PATH,
      localPath,
      relativePath,
    ),
  getLocalPathStatus: (localPath: string): Promise<SkillLocalPathStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET_LOCAL_PATH_STATUS, localPath),
  createLocalDir: (skillId: string, relativePath: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_CREATE_LOCAL_DIR,
      skillId,
      relativePath,
    ),
  listLocalFilesByPath: (
    localPath: string,
  ): Promise<SkillLocalFileTreeEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIST_LOCAL_FILES_BY_PATH, localPath),
  readLocalFileByPath: (
    localPath: string,
    relativePath: string,
  ): Promise<SkillLocalFileEntry | null> =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_READ_LOCAL_FILE_BY_PATH,
      localPath,
      relativePath,
    ),
  renameLocalPathByPath: (
    localPath: string,
    oldRelativePath: string,
    newRelativePath: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_RENAME_LOCAL_PATH_BY_PATH,
      localPath,
      oldRelativePath,
      newRelativePath,
    ),
  writeLocalFileByPath: (
    localPath: string,
    relativePath: string,
    content: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_WRITE_LOCAL_FILE_BY_PATH,
      localPath,
      relativePath,
      content,
    ),
  writeLocalFileBufferByPath: (
    localPath: string,
    relativePath: string,
    content: Uint8Array,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_WRITE_LOCAL_FILE_BUFFER_BY_PATH,
      localPath,
      relativePath,
      content,
    ),
  createLocalDirByPath: (localPath: string, relativePath: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_CREATE_LOCAL_DIR_BY_PATH,
      localPath,
      relativePath,
    ),
  copyRepoByPathToDirectory: (
    localPath: string,
    skillName: string,
    targetRootDir: string,
    options?: {
      ifExists?: "overwrite" | "skip" | "error";
      mode?: "copy" | "symlink";
    },
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_COPY_REPO_BY_PATH_TO_DIRECTORY,
      localPath,
      skillName,
      targetRootDir,
      options,
    ),
  getRepoPath: (skillId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_GET_REPO_PATH, skillId),
  syncFromRepo: (skillId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_SYNC_FROM_REPO, skillId),
  previewRepoPublish: (
    request: SkillRepoPublishPreviewRequest,
  ): Promise<SkillRepoPublishPreview> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH, request),
  publishSkillToRepo: (
    request: SkillRepoPublishRequest,
  ): Promise<SkillRepoPublishResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_PUBLISH_TO_REPO, {
      ...request,
      requestId: request.requestId ?? generateSkillRequestId(),
    }),
  onRepoPublishProgress: (
    listener: (progress: SkillRepoPublishProgressDetail) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      progress: SkillRepoPublishProgressDetail,
    ) => listener(progress);
    ipcRenderer.on(IPC_CHANNELS.SKILL_REPO_PUBLISH_PROGRESS, handler);
    return () =>
      ipcRenderer.removeListener(
        IPC_CHANNELS.SKILL_REPO_PUBLISH_PROGRESS,
        handler,
      );
  },
  listExternalEditors: (): Promise<ExternalEditorInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIST_EXTERNAL_EDITORS),
  openWithExternalEditor: (
    request: SkillOpenWithExternalEditorRequest,
  ): Promise<SkillOpenWithExternalEditorResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR, request),
  stopExternalEditorWatch: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_STOP_EXTERNAL_EDITOR_WATCH, filePath),
  selectExternalEditorApp: (): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_SELECT_EXTERNAL_EDITOR_APP),
  onExternalEditorFileChanged: (
    listener: (event: SkillExternalEditorFileChangedEvent) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      payload: SkillExternalEditorFileChangedEvent,
    ) => listener(payload);
    ipcRenderer.on(IPC_CHANNELS.SKILL_EXTERNAL_EDITOR_FILE_CHANGED, handler);
    return () =>
      ipcRenderer.removeListener(
        IPC_CHANNELS.SKILL_EXTERNAL_EDITOR_FILE_CHANGED,
        handler,
      );
  },
  versionGetAll: (skillId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_VERSION_GET_ALL, skillId),
  versionCreate: (
    skillId: string,
    note?: string,
    filesSnapshot?: SkillFileSnapshot[],
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SKILL_VERSION_CREATE,
      skillId,
      note,
      filesSnapshot,
    ),
  versionRollback: (skillId: string, version: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_VERSION_ROLLBACK, skillId, version),
  versionDelete: (skillId: string, versionId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_VERSION_DELETE, skillId, versionId),
  deleteAll: () => ipcRenderer.invoke(IPC_CHANNELS.SKILL_DELETE_ALL, true),
  insertVersionDirect: (version: SkillVersion) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILL_INSERT_VERSION_DIRECT, version),
};
