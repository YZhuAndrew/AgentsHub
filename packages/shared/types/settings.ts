/**
 * Settings type definitions
 */

import type { SkillLibraryRoot, SkillProject } from "./skill";

export type {
  SkillLibraryMigrationState,
  SkillLibraryRoot,
} from "./skill";

export interface AgentAssetConfig {
  rootPath?: string;
  skillsRelativePath?: string;
  mcpRelativePath?: string;
  pluginsRelativePath?: string;
  rulesRelativePath?: string;
  agentsRelativePath?: string;
  commandsRelativePath?: string;
  configRelativePaths?: string[];
}

export interface BuiltinAgentOverrideConfig extends AgentAssetConfig {}

export type AgentIdentityChoice = "codex" | "chatgpt";

export interface AgentIdentityPreference {
  name: AgentIdentityChoice;
  icon: AgentIdentityChoice;
}

export type AgentIdentityPreferences = Partial<
  Record<"codex", AgentIdentityPreference>
>;

export interface CustomAgentConfig {
  id: string;
  name: string;
  rootPath: string;
  enabled?: boolean;
  skillsRelativePath?: string;
  mcpRelativePath?: string;
  pluginsRelativePath?: string;
  rulesRelativePath?: string;
  agentsRelativePath?: string;
  commandsRelativePath?: string;
  configRelativePaths?: string[];
}

export type NetworkProxyMode = "system" | "direct" | "manual";

export type NetworkProxyProtocol = "http" | "https" | "socks5";

export interface NetworkProxySettings {
  mode: NetworkProxyMode;
  protocol: NetworkProxyProtocol;
  host: string;
  port: number;
  username: string;
  password: string;
  bypass: string;
}

export interface Settings {
  theme: Theme;
  language: Language;
  autoSave: boolean;
  tagFilterMode?: "single" | "multi";
  promptTagCatalog?: string[];
  defaultFolderId?: string;
  // Maximum size of a single file inside an imported Skill package, in MB.
  // Enforced by the canonical Skill library when publishing a package bundle;
  // oversized files reject the whole import with a file-specific error.
  skillPackageMaxFileMb?: number;
  // User-configured skill library directories (externally-owned authority).
  // The first entry is the default install target; an empty list means the
  // library has not been set up yet.
  skillLibraryRoots?: SkillLibraryRoot[];
  backgroundImageFileName?: string;
  backgroundImageOpacity?: number;
  backgroundImageBlur?: number;
  builtinAgentOverrides?: Record<string, BuiltinAgentOverrideConfig>;
  agentIdentityPreferences?: AgentIdentityPreferences;
  customPlatformRootPaths?: Record<string, string>;
  customAgents?: CustomAgentConfig[];
  customAgentRootPaths?: string[];
  disabledPlatformIds?: string[];
  customSkillPlatformPaths?: Record<string, string>;
  skillPlatformOrder?: string[];
  skillProjects?: SkillProject[];
  lastManualBackupAt?: string;
  lastManualBackupVersion?: string;
  autoSyncHistory?: AutoSyncHistoryEntry[];
  sync?: SyncSettings;
  device?: DeviceManagementSettings;
  updateChannel?: UpdateChannel;
  // Startup behavior — main process reads these to honor "minimize on launch"
  launchAtStartup?: boolean;
  minimizeOnLaunch?: boolean;
  // Which home module to open at launch ("last" or a module id). Typed loosely
  // here because the canonical module union is desktop-specific; the desktop
  // normalizes/validates it on read via normalizeStartupModule.
  startupModule?: string;
  // Keep a persistent status-bar (menu-bar / tray) icon even while the window
  // is open. When false, the tray is created only on minimize-to-tray.
  showTrayIcon?: boolean;
  // GitHub personal access token (optional). Used to authenticate GitHub
  // API calls in the skill store so the user isn't limited to 60 req/h.
  // Never sent to third-party hosts; only attached for api.github.com and
  // raw.githubusercontent.com. See #108.
  githubToken?: string;
  // Global desktop network proxy. Proxy passwords currently use the same
  // settings storage path as WebDAV/S3/AI credentials.
  networkProxy?: NetworkProxySettings;
  // Security
  security?: {
    masterPasswordConfigured: boolean;
    unlocked: boolean;
  };
}

export interface SyncSettings {
  enabled: boolean;
  provider: SyncProviderKind;
  endpoint?: string;
  username?: string;
  password?: string;
  remotePath?: string;
  autoSync?: boolean;
  lastSyncAt?: string;
}

export type SyncProviderKind = "manual" | "webdav" | "self-hosted" | "s3";

export type AutoSyncProviderKind = Exclude<SyncProviderKind, "manual">;

export type AutoSyncReason = "startup" | "startup-resume" | "interval";

export type AutoSyncStatus = "success" | "failed" | "skipped";

export interface AutoSyncHistoryEntry {
  id: string;
  provider: AutoSyncProviderKind;
  reason: AutoSyncReason;
  status: AutoSyncStatus;
  startedAt: string;
  finishedAt: string;
  message: string;
  localChanged?: boolean;
}

export interface DeviceManagementSettings {
  syncCadence?: "manual" | "15m" | "1h" | "1d";
  storeAutoSync?: boolean;
  storeSyncCadence?: "manual" | "1h" | "1d";
}

export type Theme = "light" | "dark" | "system";
export type Language = "en" | "zh" | "zh-TW" | "ja" | "fr" | "de" | "es";
export type UpdateChannel = "stable" | "preview";

export const DEFAULT_NETWORK_PROXY_SETTINGS: NetworkProxySettings = {
  mode: "system",
  protocol: "http",
  host: "",
  port: 7890,
  username: "",
  password: "",
  bypass: "<local>,localhost,127.0.0.1,::1",
};

export const DEFAULT_SKILL_PACKAGE_MAX_FILE_MB = 64;
export const MIN_SKILL_PACKAGE_MAX_FILE_MB = 1;
export const MAX_SKILL_PACKAGE_MAX_FILE_MB = 1024;

/** Settings-table key persisting the one-time skill library migration state. */
export const SKILL_LIBRARY_MIGRATION_STATE_KEY = "skillLibraryMigrationState";

export function normalizeSkillPackageMaxFileMb(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_SKILL_PACKAGE_MAX_FILE_MB;
  }
  return Math.min(
    MAX_SKILL_PACKAGE_MAX_FILE_MB,
    Math.max(MIN_SKILL_PACKAGE_MAX_FILE_MB, Math.round(numeric)),
  );
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  language: "zh",
  autoSave: true,
  tagFilterMode: "multi",
  promptTagCatalog: [],
  backgroundImageOpacity: 0.22,
  backgroundImageBlur: 14,
  builtinAgentOverrides: {},
  customPlatformRootPaths: {},
  customAgents: [],
  customAgentRootPaths: [],
  disabledPlatformIds: [],
  customSkillPlatformPaths: {},
  skillPlatformOrder: [],
  skillProjects: [],
  sync: {
    enabled: false,
    provider: "manual",
    autoSync: false,
  },
  device: {
    syncCadence: "manual",
    storeAutoSync: true,
    storeSyncCadence: "1d",
  },
  updateChannel: "stable",
  networkProxy: DEFAULT_NETWORK_PROXY_SETTINGS,
  skillPackageMaxFileMb: DEFAULT_SKILL_PACKAGE_MAX_FILE_MB,
  skillLibraryRoots: [],
};
