import os from "os";
import path from "path";

import {
  resolveRuntimeStorageContext,
  type RuntimeStorageContext,
} from "./runtime-storage-context";

export interface RuntimePathOverrides {
  appDataPath?: string;
  userDataPath?: string;
  productName?: string;
  exePath?: string;
  isPackaged?: boolean;
  platform?: NodeJS.Platform;
}

const DEFAULT_PRODUCT_NAME = "PromptHub";

let runtimePathOverrides: RuntimePathOverrides = {};
let runtimeStorageContext: RuntimeStorageContext | null = null;

export function configureRuntimePaths(overrides: RuntimePathOverrides): void {
  runtimePathOverrides = {
    ...runtimePathOverrides,
    ...overrides,
  };
  runtimeStorageContext = null;
}

export function resetRuntimePaths(): void {
  runtimePathOverrides = {};
  runtimeStorageContext = null;
}

export function refreshRuntimeStorageContext(): void {
  runtimeStorageContext = null;
}

function getPlatform(): NodeJS.Platform {
  return runtimePathOverrides.platform ?? process.platform;
}

function getProductName(): string {
  return runtimePathOverrides.productName ?? DEFAULT_PRODUCT_NAME;
}

function getDefaultAppDataPath(platform: NodeJS.Platform): string {
  const homeDir = os.homedir();
  if (platform === "darwin") {
    return path.join(homeDir, "Library", "Application Support");
  }
  if (platform === "win32") {
    return process.env.APPDATA || path.join(homeDir, "AppData", "Roaming");
  }
  return process.env.XDG_CONFIG_HOME || path.join(homeDir, ".config");
}

function resolveInitialUserDataPath(): string {
  return path.join(getAppDataPath(), getProductName());
}

export function getAppDataPath(): string {
  return path.resolve(
    runtimePathOverrides.appDataPath ?? getDefaultAppDataPath(getPlatform()),
  );
}

export function getUserDataPath(): string {
  return runtimePathOverrides.userDataPath
    ? path.resolve(runtimePathOverrides.userDataPath)
    : resolveInitialUserDataPath();
}

export function getRuntimeStorageContext(): RuntimeStorageContext {
  runtimeStorageContext ??= resolveRuntimeStorageContext(getUserDataPath());
  return runtimeStorageContext;
}

export function getDataDir(): string {
  return getRuntimeStorageContext().dataPath;
}

export function getLegacyDatabasePath(): string {
  return path.join(getUserDataPath(), "prompthub.db");
}

export function getDatabasePath(): string {
  return getRuntimeStorageContext().databasePath;
}

export function getConfigDir(): string {
  return getRuntimeStorageContext().configPath;
}

export function getSecretsDir(): string {
  return getRuntimeStorageContext().secretsPath;
}

export function getBackupsDir(): string {
  return getRuntimeStorageContext().backupsPath;
}

export function getCacheDir(): string {
  return getRuntimeStorageContext().cachePath;
}

export function getLogsDir(): string {
  return getRuntimeStorageContext().logsPath;
}

export function getOperationsDir(): string {
  return getRuntimeStorageContext().operationsPath;
}

export function getAssetsDir(): string {
  return getRuntimeStorageContext().assetsPath;
}

export function getAttachmentsDir(): string {
  return path.join(getAssetsDir(), "attachments");
}

export function getLegacySkillsDir(): string {
  return path.join(getUserDataPath(), "skills");
}

export function getSkillsDir(): string {
  // Under canonical-files authority, data/skills is the canonical Skill
  // resource bundle tree. The legacy managed variant containers (and the
  // package-lifecycle staging root) must stay out of it, so they resolve to
  // a disposable cache projection instead — mirroring getRulesDir().
  return getRuntimeStorageContext().localAuthority === "canonical-files"
    ? path.join(getCacheDir(), "skill-containers")
    : getRuntimeStorageContext().skillsPath;
}

export function getRulesDir(): string {
  return getRuntimeStorageContext().localAuthority === "canonical-files"
    ? path.join(getCacheDir(), "rules-workspace")
    : path.join(getDataDir(), "rules");
}

export function getLegacyWorkspaceDir(): string {
  return path.join(getUserDataPath(), "workspace");
}

export function getLegacyPromptsWorkspaceDir(): string {
  return path.join(getLegacyWorkspaceDir(), "prompts");
}

export function getPromptsDir(): string {
  return getRuntimeStorageContext().promptsPath;
}

export function getWorkspaceDir(): string {
  return getRuntimeStorageContext().workspacePath;
}

export function getPromptsWorkspaceDir(): string {
  return getRuntimeStorageContext().localAuthority === "canonical-files"
    ? path.join(getCacheDir(), "prompt-workspace")
    : getPromptsDir();
}

export function getLegacyImagesDir(): string {
  return path.join(getUserDataPath(), "images");
}

export function getImagesDir(): string {
  return getRuntimeStorageContext().imagesPath;
}

export function getGenerationsDir(): string {
  return getRuntimeStorageContext().generationsPath;
}

export function getGeneratedImagesDir(): string {
  const context = getRuntimeStorageContext();
  return context.localAuthority === "canonical-files"
    ? path.join(context.cachePath, "generated-images")
    : path.join(getGenerationsDir(), "assets");
}

export function getLegacyGeneratedImagesDir(): string {
  return path.join(getAssetsDir(), "images", "generated");
}

export function getLegacyVideosDir(): string {
  return path.join(getUserDataPath(), "videos");
}

export function getVideosDir(): string {
  return getRuntimeStorageContext().videosPath;
}

export type { RuntimeStorageContext } from "./runtime-storage-context";
export {
  CURRENT_LAYOUT_EPOCH,
  CURRENT_LAYOUT_STATE_FORMAT_VERSION,
  LAYOUT_STATE_FILE_NAME,
  LEGACY_LAYOUT_EPOCH,
  deriveLocalResourceDeviceId,
  deriveStorageRootIdentity,
  localResourceDeviceIdFromRootIdentity,
  readRuntimeLayoutState,
  resolveRuntimeStorageContext,
  writeRuntimeLayoutState,
} from "./runtime-storage-context";
