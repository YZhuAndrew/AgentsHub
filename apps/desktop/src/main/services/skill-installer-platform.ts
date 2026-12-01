/**
 * Platform management for MCP skill installation (Claude, Cursor, etc.)
 * and SKILL.md multi-platform distribution.
 */
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import {
  linkRepoToTargetAtomic,
  SHARED_AGENT_SKILLS_TARGET_ID,
  sharedSkillDistributionService,
} from "@agentshub/core";
import {
  SKILL_PLATFORMS,
  type SkillPlatform,
} from "@agentshub/shared/constants/platforms";
import type {
  Skill,
  SkillDeployDirtyTargetInfo,
  SkillPlatformInstallOverwriteOptions,
  SkillPlatformInstallStatus,
  SkillPlatformInstallStatusMap,
  SkillPlatformInstallResult,
} from "@agentshub/shared/types";
import {
  fileExists,
  getErrorCode,
  getSkillsDirAccessor,
  initSkillsDir,
  validateSkillName,
} from "./skill-installer-internal";
import {
  isInternalSkillRepoEntry,
  saveContentToLocalRepo,
} from "./skill-installer-repo";
import {
  computeDeployDirectoryFingerprint,
  inspectDeployTarget,
} from "./skill-deploy-target-guard";
import {
  getCherryStudioSkillStatus,
  installCherryStudioSkill,
  isCherryStudioPlatform,
  resolveCherryStudioSkillTargetDir,
  uninstallCherryStudioSkill,
} from "./cherry-studio-skill-platform";
import {
  getPlatformSkillsDir,
  getPlatformRootDir,
  getConfiguredBuiltinAgentPlatformIds,
  getCustomAgentPlatforms,
  validateMCPConfig,
} from "./skill-installer-utils";
import { createNativeCommandRunner } from "./native-command";

interface SkillMdInstallOptions {
  /** Source directory for conservative removal ownership checks. */
  canonicalRepoPath?: string;
  legacySkillNames?: string[];
  /**
   * Set by the renderer after the user explicitly confirmed overwriting a
   * deployment target that was modified outside of AgentsHub deploys.
   */
  overwriteDirtyTarget?: boolean;
}

type SkillPlatformIdentity = Pick<
  Skill,
  "id" | "name" | "source_id" | "source_url" | "local_repo_path"
>;

export interface PlatformActivationRecord {
  skillId: string;
  skillName: string;
  /**
   * Canonical directory fingerprint recorded when AgentsHub last deployed
   * this skill to the platform. A target still matching it was not edited
   * externally, so redeploying over it needs no confirmation.
   */
  deployedFingerprint?: string;
}

export type PlatformActivationMap = Record<string, PlatformActivationRecord>;

export const PLATFORM_ACTIVATION_STATE_FILE =
  ".prompthub-platform-activations.json";
export const MAX_PLATFORM_ACTIVATION_RECORDS = 512;

function getPlatformActivationStatePath(platform: SkillPlatform): string {
  return path.join(
    getPlatformSkillsDir(platform),
    PLATFORM_ACTIVATION_STATE_FILE,
  );
}

async function readPlatformActivationState(
  platform: SkillPlatform,
): Promise<PlatformActivationMap> {
  const statePath = getPlatformActivationStatePath(platform);
  const exists = await fileExists(statePath);
  if (!exists) {
    return {};
  }

  try {
    const raw = await fs.readFile(statePath, "utf-8");
    return parsePlatformActivationState(raw);
  } catch {
    return {};
  }
}

/**
 * Read every supported platform's activation state once. Pass the returned
 * map into the batch status helpers so N skills share one set of reads
 * instead of re-reading the same files per skill.
 * 每个平台激活状态只读一次；批量状态查询复用该结果，避免同一批文件被
 * 每个技能重复读取。
 */
export async function prefetchPlatformActivationStates(): Promise<
  Map<string, PlatformActivationMap>
> {
  const states = new Map<string, PlatformActivationMap>();
  for (const platform of getSupportedPlatforms()) {
    states.set(platform.id, await readPlatformActivationState(platform));
  }
  return states;
}

export function parsePlatformActivationState(
  raw: string,
): PlatformActivationMap {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const entries = Object.entries(parsed);
    return Object.fromEntries(
      entries.filter(
        ([, value]) =>
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          typeof (value as PlatformActivationRecord).skillId === "string" &&
          typeof (value as PlatformActivationRecord).skillName === "string",
      ),
    );
  } catch {
    return {};
  }
}

async function writePlatformActivationState(
  platform: SkillPlatform,
  state: PlatformActivationMap,
): Promise<void> {
  const statePath = getPlatformActivationStatePath(platform);
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  await fs.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf-8");
}

async function setPlatformActivation(
  platform: SkillPlatform,
  skill: Pick<Skill, "id" | "name">,
  deployedFingerprint?: string,
): Promise<void> {
  const state = await readPlatformActivationState(platform);
  const record: PlatformActivationRecord = {
    skillId: skill.id,
    skillName: skill.name,
  };
  if (deployedFingerprint !== undefined) {
    record.deployedFingerprint = deployedFingerprint;
  }
  state[skill.name] = record;
  await writePlatformActivationState(platform, state);
}

async function clearPlatformActivation(
  platform: SkillPlatform,
  skill: Pick<Skill, "id" | "name">,
): Promise<void> {
  const state = await readPlatformActivationState(platform);
  const current = state[skill.name];
  if (!current) {
    return;
  }
  if (current.skillId !== skill.id) {
    return;
  }
  delete state[skill.name];
  await writePlatformActivationState(platform, state);
}

/**
 * Inspect the platform deployment target for a skill before an install
 * overwrites it. Returns dirty-target info when the target was modified
 * outside of AgentsHub deploys and must not be replaced silently; callers
 * pass the result back to the renderer for an explicit overwrite decision.
 * Callers skip this check entirely when `overwriteDirtyTarget` is set.
 */
async function inspectExistingDeployTarget(
  platform: SkillPlatform,
  skillName: string,
  canonicalDir: string,
): Promise<SkillDeployDirtyTargetInfo | undefined> {
  const targetDir = isCherryStudioPlatform(platform.id)
    ? resolveCherryStudioSkillTargetDir(platform, skillName)
    : path.join(getPlatformSkillsDir(platform), skillName);
  const activationState = await readPlatformActivationState(platform);
  const inspection = await inspectDeployTarget({
    targetDir,
    canonicalDir,
    record: activationState[skillName],
  });
  if (inspection.state !== "modified-copy") {
    return undefined;
  }
  return {
    targetPath: inspection.targetPath,
    targetFingerprint: inspection.targetFingerprint,
    canonicalFingerprint: inspection.canonicalFingerprint,
  };
}

async function isPlatformActivationCurrent(
  platform: SkillPlatform,
  skill: Pick<Skill, "id" | "name">,
  prefetchedStates?: Map<string, PlatformActivationMap>,
): Promise<boolean> {
  const state =
    prefetchedStates?.get(platform.id) ??
    (await readPlatformActivationState(platform));
  const current = state[skill.name];
  if (!current) {
    return false;
  }
  return current.skillId === skill.id;
}

function isRemoteUrl(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(value);
}

function resolveLocalSkillSourceDir(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || isRemoteUrl(trimmed)) {
    return null;
  }

  const resolved = path.resolve(trimmed);
  return path.basename(resolved).toLowerCase() === "skill.md"
    ? path.dirname(resolved)
    : resolved;
}

function getDirectPlatformSkillName(
  platform: SkillPlatform,
  sourceDir: string,
): string | null {
  const skillsDir = path.resolve(getPlatformSkillsDir(platform));
  const resolvedSourceDir = path.resolve(sourceDir);
  const relative = path.relative(skillsDir, resolvedSourceDir);

  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }

  const segments = relative.split(path.sep).filter(Boolean);
  return segments.length === 1 ? segments[0] : null;
}

async function inspectSkillSourcePathInstall(
  platform: SkillPlatform,
  skill: SkillPlatformIdentity,
): Promise<SkillPlatformInstallStatus | null> {
  const sourceDirs = Array.from(
    new Set(
      [skill.source_url, skill.local_repo_path]
        .map(resolveLocalSkillSourceDir)
        .filter((value): value is string => Boolean(value)),
    ),
  );

  for (const sourceDir of sourceDirs) {
    const platformSkillName = getDirectPlatformSkillName(platform, sourceDir);
    if (!platformSkillName) {
      continue;
    }

    const status = await inspectPlatformSkillInstall(
      platform,
      platformSkillName,
    );
    if (status.installed) {
      return status;
    }
  }

  return null;
}

async function removePlatformSkillDir(
  platform: SkillPlatform,
  platformSkillName: string,
  sourceDir?: string,
): Promise<void> {
  validateSkillName(platformSkillName);
  const skillsDir = getPlatformSkillsDir(platform);
  const skillDir = path.join(skillsDir, platformSkillName);
  if (!(await fileExists(skillDir))) return;
  // Conservative removal: symlinks unlink themselves (the library directory
  // survives); a real directory only disappears when its content matches
  // what AgentsHub deployed — modified copies need user confirmation.
  // 保守移除：软链只删自身（库目录幸存）；真实目录只有内容与部署指纹一致
  // 才删，被改过的副本需要用户确认。
  let stats;
  try {
    stats = await fs.lstat(skillDir);
  } catch (error: unknown) {
    if ((error as { code?: string }).code === "ENOENT") return;
    throw error;
  }
  if (stats.isSymbolicLink()) {
    await fs.unlink(skillDir);
    return;
  }
  if (!stats.isDirectory()) {
    await fs.rm(skillDir, { force: true });
    return;
  }
  if (!sourceDir) {
    // Cannot prove ownership: keep the directory and let the caller report.
    // 无法证明归属：保留目录，由调用方上报。
    console.warn(
      `Kept non-link platform skill directory (owner unknown): ${skillDir}`,
    );
    return;
  }
  const inspection = await inspectDeployTarget({
    targetDir: skillDir,
    canonicalDir: sourceDir,
  });
  if (inspection.state === "unmodified-copy") {
    await fs.rm(skillDir, { recursive: true, force: true });
    return;
  }
  console.warn(
    `Kept modified copy at ${skillDir}; user confirmation required for removal`,
  );
  throw new Error(
    `Platform skill directory "${platformSkillName}" was modified after install; confirm its removal before uninstalling`,
  );
}

async function cleanupLegacyPlatformSkillDirs(
  platform: SkillPlatform,
  effectivePlatformSkillName: string,
  legacySkillNames?: string[],
): Promise<void> {
  if (!legacySkillNames || legacySkillNames.length === 0) {
    return;
  }

  for (const legacyName of legacySkillNames) {
    if (!legacyName || legacyName === effectivePlatformSkillName) {
      continue;
    }
    await removePlatformSkillDir(platform, legacyName);
  }
}

async function cleanupLegacyCherryStudioSkills(
  platform: SkillPlatform,
  effectivePlatformSkillName: string,
  legacySkillNames?: string[],
): Promise<void> {
  if (!legacySkillNames || legacySkillNames.length === 0) {
    return;
  }

  for (const legacyName of legacySkillNames) {
    if (!legacyName || legacyName === effectivePlatformSkillName) {
      continue;
    }
    await uninstallCherryStudioSkill(platform, legacyName);
  }
}

// ==================== Config path resolution ====================

function getPlatformConfigPath(platform: "claude" | "cursor"): string {
  const homeDir = os.homedir();
  if (platform === "claude") {
    switch (process.platform) {
      case "darwin":
        return path.join(
          homeDir,
          "Library/Application Support/Claude/claude_desktop_config.json",
        );
      case "win32":
        return path.join(
          homeDir,
          "AppData/Roaming/Claude/claude_desktop_config.json",
        );
      default:
        return path.join(homeDir, ".config/claude/claude_desktop_config.json");
    }
  }
  // cursor uses the same path on all platforms
  return path.join(homeDir, ".cursor/mcp.json");
}

// ==================== Config file locking ====================

/**
 * Per-path mutex to prevent concurrent config file read-modify-write races.
 */
const configLocks = new Map<string, Promise<void>>();

async function withConfigLock<T>(
  configPath: string,
  fn: () => Promise<T>,
): Promise<T> {
  // Wait for any pending operation on this config file
  const pending = configLocks.get(configPath) ?? Promise.resolve();
  let release: () => void;
  const lock = new Promise<void>((resolve) => {
    release = resolve;
  });
  configLocks.set(configPath, lock);
  await pending;
  try {
    return await fn();
  } finally {
    release!();
    if (configLocks.get(configPath) === lock) {
      configLocks.delete(configPath);
    }
  }
}

// ==================== MCP platform install/uninstall ====================

export async function installToPlatform(
  platform: "claude" | "cursor",
  name: string,
  mcpConfig: unknown,
): Promise<void> {
  if (platform !== "claude" && platform !== "cursor") {
    throw new Error(`Unsupported platform: ${platform}`);
  }
  // Runtime validation of MCP config structure before writing to platform config
  validateMCPConfig(mcpConfig, name);

  const configPath = getPlatformConfigPath(platform);

  return withConfigLock(configPath, async () => {
    if (!(await fileExists(configPath))) {
      // If file doesn't exist, create a basic one
      const dir = path.dirname(configPath);
      await fs.mkdir(dir, { recursive: true });
      const initialConfig = { mcpServers: {} };
      await fs.writeFile(configPath, JSON.stringify(initialConfig, null, 2));
    }

    try {
      const content = await fs.readFile(configPath, "utf-8");
      // Safe: JSON.parse returns `any`; narrowed to Record for property access
      const config = JSON.parse(content) as Record<string, unknown>;

      // Handle different key variations
      if (!config.mcpServers && !config.mcp_servers && !config.servers) {
        config.mcpServers = {};
      }

      const serversKey = config.mcpServers
        ? "mcpServers"
        : config.mcp_servers
          ? "mcp_servers"
          : "servers";

      // Merge config
      // mcpConfig is expected to be { servers: { name: config } }
      // Safe: mcpConfig is validated by validateMCPConfig before reaching here
      const configObj = mcpConfig as Record<string, unknown>;
      const sourceServers =
        configObj.servers && typeof configObj.servers === "object"
          ? // Safe: guarded by typeof check above
            (configObj.servers as Record<string, unknown>)
          : { [name]: mcpConfig };
      const sourceServerEntries = Object.entries(sourceServers);
      if (
        sourceServerEntries.length !== 1 ||
        sourceServerEntries[0][0] !== name
      ) {
        throw new Error(
          "MCP config must contain exactly one server entry matching the skill name",
        );
      }
      await fs.copyFile(configPath, `${configPath}.bak`);
      config[serversKey] = {
        // Safe: config[serversKey] is initialized above if missing
        ...(config[serversKey] as Record<string, unknown>),
        [name]: sourceServerEntries[0][1],
      };

      await fs.writeFile(configPath, JSON.stringify(config, null, 2));
      console.log(`Successfully installed skill ${name} to ${platform}`);
    } catch (error) {
      console.error(`Failed to install to ${platform}:`, error);
      throw error;
    }
  });
}

export async function uninstallFromPlatform(
  platform: "claude" | "cursor",
  name: string,
): Promise<void> {
  const configPath = getPlatformConfigPath(platform);

  return withConfigLock(configPath, async () => {
    if (!(await fileExists(configPath))) return;

    try {
      const content = await fs.readFile(configPath, "utf-8");
      const config = JSON.parse(content);

      const serversKey = config.mcpServers
        ? "mcpServers"
        : config.mcp_servers
          ? "mcp_servers"
          : "servers";

      if (config[serversKey] && config[serversKey][name]) {
        delete config[serversKey][name];
        await fs.writeFile(configPath, JSON.stringify(config, null, 2));
        console.log(`Successfully uninstalled skill ${name} from ${platform}`);
      }
    } catch (e) {
      console.error(`Failed to uninstall from ${platform}:`, e);
      throw e;
    }
  });
}

export async function getPlatformStatus(
  name: string,
): Promise<Record<string, boolean>> {
  const status: Record<string, boolean> = { claude: false, cursor: false };

  const check = async (platform: "claude" | "cursor"): Promise<void> => {
    const configPath = getPlatformConfigPath(platform);
    if (!(await fileExists(configPath))) return;
    try {
      const content = await fs.readFile(configPath, "utf-8");
      const config = JSON.parse(content);
      const servers =
        config.mcpServers || config.mcp_servers || config.servers || {};
      if (servers[name]) status[platform] = true;
    } catch (e) {
      console.error("Failed to read platform config:", e);
    }
  };

  await check("claude");
  await check("cursor");

  return status;
}

// ==================== SKILL.md multi-platform ====================

async function copySkillRepoToPlatform(
  sourceDir: string,
  targetDir: string,
): Promise<void> {
  const canonicalSourceDir = await fs.realpath(sourceDir);
  await fs.rm(targetDir, { recursive: true, force: true });
  await fs.cp(canonicalSourceDir, targetDir, {
    recursive: true,
    filter: async (_src, dest) => {
      const relativePath = path.relative(targetDir, dest);
      if (!relativePath || relativePath === "") {
        return true;
      }

      return !isInternalSkillRepoEntry(relativePath);
    },
  });
}

/**
 * Get list of supported platforms.
 */
export function getSupportedPlatforms(): SkillPlatform[] {
  const configuredBuiltinIds = new Set(getConfiguredBuiltinAgentPlatformIds());
  const builtinPlatforms = SKILL_PLATFORMS.map((platform) =>
    configuredBuiltinIds.has(platform.id)
      ? { ...platform, isConfigured: true }
      : platform,
  );

  return [...builtinPlatforms, ...getCustomAgentPlatforms()];
}

/**
 * Detect which AI tools are installed on the system.
 */
export interface DetectInstalledPlatformsOptions {
  pathExists?: (candidate: string) => Promise<boolean>;
  resolveExecutable?: (candidate: string) => Promise<string | null>;
}

export async function detectInstalledPlatforms(
  options: DetectInstalledPlatformsOptions = {},
): Promise<string[]> {
  const installed: string[] = [];
  const pathExists = options.pathExists ?? fileExists;
  const resolveExecutable =
    options.resolveExecutable ?? createNativeCommandRunner().resolve;

  for (const platform of getSupportedPlatforms()) {
    if (platform.assetModel === "plugin-harness") {
      const rootExists = await pathExists(getPlatformRootDir(platform));
      let cliExists = false;
      for (const candidate of platform.cli?.executableCandidates || []) {
        if (await resolveExecutable(candidate)) {
          cliExists = true;
          break;
        }
      }
      if (rootExists || cliExists) installed.push(platform.id);
      continue;
    }
    const skillsDir = getPlatformSkillsDir(platform);
    // Check if the parent directory exists (e.g., ~/.claude means Claude Code is installed)
    const parentDir = path.dirname(skillsDir);

    if (await pathExists(parentDir)) {
      installed.push(platform.id);
    }
  }

  return installed;
}

/**
 * Install SKILL.md to a specific platform.
 *
 * Also ensures the canonical copy in the local repo exists.
 */
export async function installSkillMd(
  skillName: string,
  skillMdContent: string,
  platformId: string,
  canonicalRepoPath?: string,
  options?: SkillMdInstallOptions,
): Promise<void> {
  validateSkillName(skillName);
  const platform = getSupportedPlatforms().find((p) => p.id === platformId);
  if (!platform) {
    throw new Error(`Unknown platform: ${platformId}`);
  }

  // Ensure the canonical copy exists in local repo
  const canonicalDir =
    canonicalRepoPath ??
    (await saveContentToLocalRepo(skillName, skillMdContent));

  const skillsDir = getPlatformSkillsDir(platform);
  const skillDir = path.join(skillsDir, skillName);

  try {
    if (isCherryStudioPlatform(platform.id)) {
      await installCherryStudioSkill(platform, skillName, canonicalDir);
      await cleanupLegacyCherryStudioSkills(
        platform,
        skillName,
        options?.legacySkillNames,
      );
      console.log(
        `Successfully registered skill directory for "${skillName}" in ${platform.name}`,
      );
      return;
    }

    await fs.mkdir(skillsDir, { recursive: true });
    await copySkillRepoToPlatform(canonicalDir, skillDir);
    await cleanupLegacyPlatformSkillDirs(
      platform,
      skillName,
      options?.legacySkillNames,
    );

    console.log(
      `Successfully installed skill directory for "${skillName}" to ${platform.name} at ${skillDir}`,
    );
  } catch (error) {
    console.error(
      `Failed to install skill directory to ${platform.name}:`,
      error,
    );
    throw error;
  }
}

/**
 * Uninstall SKILL.md from a specific platform.
 */
export async function uninstallSkillMd(
  skillName: string,
  platformId: string,
  options?: SkillMdInstallOptions,
): Promise<void> {
  validateSkillName(skillName);
  const platform = getSupportedPlatforms().find((p) => p.id === platformId);
  if (!platform) {
    throw new Error(`Unknown platform: ${platformId}`);
  }

  try {
    if (isCherryStudioPlatform(platform.id)) {
      await uninstallCherryStudioSkill(platform, skillName);
      await cleanupLegacyCherryStudioSkills(
        platform,
        skillName,
        options?.legacySkillNames,
      );
      console.log(
        `Successfully unregistered SKILL.md for "${skillName}" from ${platform.name}`,
      );
      return;
    }

    await removePlatformSkillDir(platform, skillName, options?.canonicalRepoPath);
    await cleanupLegacyPlatformSkillDirs(
      platform,
      skillName,
      options?.legacySkillNames,
    );
    console.log(
      `Successfully uninstalled SKILL.md for "${skillName}" from ${platform.name}`,
    );
  } catch (error) {
    console.error(`Failed to uninstall SKILL.md from ${platform.name}:`, error);
    throw error;
  }
}

/**
 * Get SKILL.md installation status across all platforms
 */
export async function getSkillMdInstallStatus(
  skillName: string,
  options?: SkillMdInstallOptions,
): Promise<Record<string, boolean>> {
  validateSkillName(skillName);
  const status: Record<string, boolean> = {};

  for (const platform of getSupportedPlatforms()) {
    const skillsDir = getPlatformSkillsDir(platform);
    const platformSkillNames = [
      skillName,
      ...(options?.legacySkillNames ?? []),
    ].filter((value, index, list) => value && list.indexOf(value) === index);

    status[platform.id] = false;
    for (const platformSkillName of platformSkillNames) {
      if (isCherryStudioPlatform(platform.id)) {
        if (await getCherryStudioSkillStatus(platform, platformSkillName)) {
          status[platform.id] = true;
          break;
        }
        continue;
      }

      const skillMdPath = path.join(skillsDir, platformSkillName, "SKILL.md");
      console.log(
        "SVC FILE_EXISTS:",
        skillMdPath,
        (fileExists as unknown as { mock?: { calls: unknown[][] } }).mock
          ? `calls=${(fileExists as unknown as { mock: { calls: unknown[][] } }).mock.calls.length}`
          : "no-mock",
      );
      if (await fileExists(skillMdPath)) {
        status[platform.id] = true;
        break;
      }
    }
  }

  return status;
}

async function inspectPlatformSkillInstall(
  platform: SkillPlatform,
  platformSkillName: string,
): Promise<SkillPlatformInstallStatus> {
  validateSkillName(platformSkillName);
  if (isCherryStudioPlatform(platform.id)) {
    if (!(await getCherryStudioSkillStatus(platform, platformSkillName))) {
      return { installed: false };
    }

    const skillDir = path.join(
      getPlatformSkillsDir(platform),
      platformSkillName,
    );
    try {
      const stat = await fs.lstat(skillDir);
      return {
        installed: true,
        mode: stat.isSymbolicLink() ? "symlink" : "copy",
      };
    } catch {
      return { installed: true, mode: "copy" };
    }
  }

  const skillDir = path.join(getPlatformSkillsDir(platform), platformSkillName);
  const skillMdPath = path.join(skillDir, "SKILL.md");

  try {
    const stat = await fs.lstat(skillDir);
    if (stat.isSymbolicLink()) {
      return { installed: true, mode: "symlink" };
    }
    if (stat.isDirectory() || stat.isFile()) {
      return {
        installed: await fileExists(skillMdPath),
        mode: "copy",
      };
    }
  } catch (error: unknown) {
    if (getErrorCode(error) !== "ENOENT") {
      throw error;
    }
  }

  if (await fileExists(skillMdPath)) {
    return { installed: true, mode: "copy" };
  }

  return { installed: false };
}

export async function getSkillMdInstallStatusDetails(
  skillName: string,
  options?: SkillMdInstallOptions,
): Promise<SkillPlatformInstallStatusMap> {
  validateSkillName(skillName);
  const status: SkillPlatformInstallStatusMap = {};

  for (const platform of getSupportedPlatforms()) {
    const platformSkillNames = [
      skillName,
      ...(options?.legacySkillNames ?? []),
    ].filter((value, index, list) => value && list.indexOf(value) === index);

    status[platform.id] = { installed: false };
    for (const platformSkillName of platformSkillNames) {
      const installStatus = await inspectPlatformSkillInstall(
        platform,
        platformSkillName,
      );
      if (installStatus.installed) {
        status[platform.id] = installStatus;
        break;
      }
    }
  }

  return status;
}

/**
 * Install SKILL.md to a platform via symlink (soft install)
 *
 * Creates a platform skill directory as a directory symlink to the managed
 * repo. This makes the entire skill folder the installation unit.
 */
export async function installSkillMdSymlink(
  skillName: string,
  skillMdContent: string,
  platformId: string,
  canonicalRepoPath?: string,
  options?: SkillMdInstallOptions,
): Promise<SkillPlatformInstallResult> {
  const mainSkillsDir = getSkillsDirAccessor();
  validateSkillName(skillName);
  const platform = getSupportedPlatforms().find((p) => p.id === platformId);
  if (!platform) {
    throw new Error(`Unknown platform: ${platformId}`);
  }

  await initSkillsDir();

  // 1. Write the canonical copy into AgentsHub's own skills dir
  const canonicalDir = canonicalRepoPath ?? path.join(mainSkillsDir, skillName);
  if (!canonicalRepoPath) {
    await fs.mkdir(canonicalDir, { recursive: true });
    await fs.writeFile(
      path.join(canonicalDir, "SKILL.md"),
      skillMdContent,
      "utf-8",
    );
  }

  // 2. Create a platform skill dir as a directory symlink to the managed repo
  const platformSkillsDir = getPlatformSkillsDir(platform);
  const platformSkillDir = path.join(platformSkillsDir, skillName);

  // Refuse to clobber a deployment target that was modified outside of
  // AgentsHub deploys. Copy fallbacks run after this check, so one guard
  // covers the symlink path, the copy fallback, and Cherry Studio's
  // forced-copy branch below.
  if (!options?.overwriteDirtyTarget) {
    const dirtyTarget = await inspectExistingDeployTarget(
      platform,
      skillName,
      canonicalDir,
    );
    if (dirtyTarget) {
      return {
        requestedMode: "symlink",
        effectiveMode: "symlink",
        dirtyTarget,
      };
    }
  }

  const fallbackInstall = async (
    reason: string,
  ): Promise<SkillPlatformInstallResult> => {
    console.warn(
      `Symlink install unsupported for "${skillName}" on ${platform.name}; falling back to copy install. Reason: ${reason}`,
    );
    await installSkillMd(
      skillName,
      skillMdContent,
      platformId,
      canonicalDir,
      options,
    );
    return {
      requestedMode: "symlink",
      effectiveMode: "copy",
      fallbackReason: reason,
    };
  };

  try {
    if (isCherryStudioPlatform(platform.id)) {
      // Cherry Studio's library reconcile deletes symlinked entries from
      // Data/Skills and prunes their rows, so symlink requests must land as
      // real copies. The renderer's copy-fallback pipeline surfaces the
      // reason to the user.
      await installCherryStudioSkill(platform, skillName, canonicalDir);
      await cleanupLegacyCherryStudioSkills(
        platform,
        skillName,
        options?.legacySkillNames,
      );
      return {
        requestedMode: "symlink",
        effectiveMode: "copy",
        fallbackReason:
          "Cherry Studio deletes symlinks from its managed skill library during reconcile",
      };
    }

    // Ensure parent exists
    await fs.mkdir(platformSkillsDir, { recursive: true });

    // Remove existing target if present (file, dir, or broken symlink)
    try {
      // Atomic swap: the previous link (or consented real directory) is
      // never missing at rest; the shared core helper refuses real
      // directories unless the dirty-target guard consented above via
      // overwriteDirtyTarget.
      // 原子交换：旧链接（或已同意的真实目录）不会有缺失瞬间；共用核心
      // 助手拒绝真实目录，除非上方脏目标守卫已经 overwriteDirtyTarget
      // 同意替换。
      // Reaching here means the dirty-target guard already passed: an
      // identical copy is safe to swap, a modified copy required explicit
      // overwrite consent above. So the real-directory protection can be
      // lifted for this swap.
      // 走到这里说明脏目标守卫已放行：完全一致的副本可安全换链，被改副本
      // 需要显式覆盖同意。因此本次交换可解除真实目录保护。
      await linkRepoToTargetAtomic(canonicalDir, platformSkillDir, {
        replaceRealDirectory: true,
      });
    } catch (error: unknown) {
      if (getErrorCode(error) !== "ENOENT") throw error;
    }

    await cleanupLegacyPlatformSkillDirs(
      platform,
      skillName,
      options?.legacySkillNames,
    );
    console.log(
      `Symlinked "${skillName}" repo directory → ${platform.name}: ${canonicalDir} → ${platformSkillDir}`,
    );
    return {
      requestedMode: "symlink",
      effectiveMode: "symlink",
    };
  } catch (error) {
    const code = getErrorCode(error);
    const message = error instanceof Error ? error.message : String(error);
    // Windows needs either admin or Developer Mode to call CreateSymbolicLink.
    // macOS/Linux commonly fail with EACCES on read-only file systems. In all
    // these cases the copy fallback is the right behavior — the user still
    // gets the skill installed. We log a structured warning so that a
    // partial-failure toast (see renderer #93 handling) can tell the user
    // that a copy was used instead of a symlink.
    if (
      code === "EPERM" ||
      code === "EACCES" ||
      code === "ENOTSUP" ||
      code === "UNKNOWN"
    ) {
      return fallbackInstall(`${code}: ${message}`);
    }

    console.error(
      `Failed to create symlink for "${skillName}" to ${platform.name}:`,
      error,
    );
    // Rethrow with a more actionable message so the renderer can show a
    // localizable error. The raw node error message is preserved in .cause.
    const formatted = new Error(
      `Symlink install failed for "${skillName}" on ${platform.name}: ${message}${
        code ? ` (${code})` : ""
      }`,
    );
    if (error instanceof Error) {
      (formatted as Error & { cause?: unknown }).cause = error;
    }
    throw formatted;
  }
}

export async function installSkillMdForSkill(
  skill: SkillPlatformIdentity,
  skillMdContent: string,
  platformId: string,
  canonicalRepoPath?: string,
  legacySkillNames?: string[],
  options?: SkillPlatformInstallOverwriteOptions,
): Promise<SkillPlatformInstallResult> {
  if (platformId === SHARED_AGENT_SKILLS_TARGET_ID) {
    const sourcePath =
      canonicalRepoPath ??
      (await saveContentToLocalRepo(skill.name, skillMdContent));
    await sharedSkillDistributionService.install({
      skillId: skill.id,
      skillName: skill.name,
      sourcePath,
      mode: "copy",
    });
    return { requestedMode: "copy", effectiveMode: "copy" };
  }
  const platform = getSupportedPlatforms().find(
    (entry) => entry.id === platformId,
  );
  if (!platform) {
    throw new Error(`Unknown platform: ${platformId}`);
  }

  const canonicalDir =
    canonicalRepoPath ?? (await saveContentToLocalRepo(skill.name, skillMdContent));

  if (!options?.overwriteDirtyTarget) {
    const dirtyTarget = await inspectExistingDeployTarget(
      platform,
      skill.name,
      canonicalDir,
    );
    if (dirtyTarget) {
      return { requestedMode: "copy", effectiveMode: "copy", dirtyTarget };
    }
  }

  await installSkillMd(skill.name, skillMdContent, platformId, canonicalDir, {
    legacySkillNames,
  });
  await setPlatformActivation(
    platform,
    skill,
    await computeDeployDirectoryFingerprint(canonicalDir),
  );
  return { requestedMode: "copy", effectiveMode: "copy" };
}

export async function installSkillMdSymlinkForSkill(
  skill: SkillPlatformIdentity,
  skillMdContent: string,
  platformId: string,
  canonicalRepoPath?: string,
  legacySkillNames?: string[],
  options?: SkillPlatformInstallOverwriteOptions,
): Promise<SkillPlatformInstallResult> {
  if (platformId === SHARED_AGENT_SKILLS_TARGET_ID) {
    const sourcePath =
      canonicalRepoPath ??
      (await saveContentToLocalRepo(skill.name, skillMdContent));
    const result = await sharedSkillDistributionService.install({
      skillId: skill.id,
      skillName: skill.name,
      sourcePath,
      mode: "symlink",
    });
    return {
      requestedMode: "symlink",
      effectiveMode: result.effectiveMode ?? "symlink",
    };
  }
  const platform = getSupportedPlatforms().find(
    (entry) => entry.id === platformId,
  );
  if (!platform) {
    throw new Error(`Unknown platform: ${platformId}`);
  }

  const canonicalDir =
    canonicalRepoPath ?? (await saveContentToLocalRepo(skill.name, skillMdContent));
  const result = await installSkillMdSymlink(
    skill.name,
    skillMdContent,
    platformId,
    canonicalDir,
    { legacySkillNames, overwriteDirtyTarget: options?.overwriteDirtyTarget },
  );
  if (result.dirtyTarget) {
    return result;
  }
  await setPlatformActivation(
    platform,
    skill,
    await computeDeployDirectoryFingerprint(canonicalDir),
  );
  return result;
}

export async function uninstallSkillMdForSkill(
  skill: SkillPlatformIdentity,
  platformId: string,
  legacySkillNames?: string[],
  canonicalRepoPath?: string,
): Promise<void> {
  if (platformId === SHARED_AGENT_SKILLS_TARGET_ID) {
    await sharedSkillDistributionService.uninstall({
      skillId: skill.id,
      skillName: skill.name,
    });
    return;
  }
  const platform = getSupportedPlatforms().find(
    (entry) => entry.id === platformId,
  );
  if (!platform) {
    throw new Error(`Unknown platform: ${platformId}`);
  }

  await uninstallSkillMd(skill.name, platformId, {
    legacySkillNames,
    canonicalRepoPath,
  });
  await clearPlatformActivation(platform, skill);
}

export async function getSkillMdInstallStatusForSkill(
  skill: SkillPlatformIdentity,
  legacySkillNames?: string[],
  prefetchedActivationStates?: Map<string, PlatformActivationMap>,
): Promise<Record<string, boolean>> {
  const baseStatus = await getSkillMdInstallStatus(skill.name, {
    legacySkillNames,
  });
  const status: Record<string, boolean> = {};

  for (const platform of getSupportedPlatforms()) {
    if (
      baseStatus[platform.id] &&
      (await isPlatformActivationCurrent(
        platform,
        skill,
        prefetchedActivationStates,
      ))
    ) {
      status[platform.id] = true;
      continue;
    }

    status[platform.id] = Boolean(
      await inspectSkillSourcePathInstall(platform, skill),
    );
  }
  const sharedStatus = await sharedSkillDistributionService.getStatus({
    skillId: skill.id,
    skillName: skill.name,
  });
  status[SHARED_AGENT_SKILLS_TARGET_ID] =
    sharedStatus.state === "managed-clean" ||
    sharedStatus.state === "managed-modified";

  return status;
}

export async function getSkillMdInstallStatusDetailsForSkill(
  skill: SkillPlatformIdentity,
  legacySkillNames?: string[],
  prefetchedActivationStates?: Map<string, PlatformActivationMap>,
): Promise<SkillPlatformInstallStatusMap> {
  const baseStatus = await getSkillMdInstallStatusDetails(skill.name, {
    legacySkillNames,
  });
  const status: SkillPlatformInstallStatusMap = {};

  for (const platform of getSupportedPlatforms()) {
    const installStatus = baseStatus[platform.id] ?? { installed: false };
    if (
      installStatus.installed &&
      (await isPlatformActivationCurrent(
        platform,
        skill,
        prefetchedActivationStates,
      ))
    ) {
      status[platform.id] = installStatus;
      continue;
    }

    status[platform.id] = (await inspectSkillSourcePathInstall(
      platform,
      skill,
    )) ?? {
      installed: false,
    };
  }
  const sharedStatus = await sharedSkillDistributionService.getStatus({
    skillId: skill.id,
    skillName: skill.name,
  });
  status[SHARED_AGENT_SKILLS_TARGET_ID] = {
    installed:
      sharedStatus.state === "managed-clean" ||
      sharedStatus.state === "managed-modified",
    mode: sharedStatus.effectiveMode,
  };

  return status;
}
