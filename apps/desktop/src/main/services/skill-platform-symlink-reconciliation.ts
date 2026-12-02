import { randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";

import type { Skill } from "@agentshub/shared/types";

import { getErrorCode } from "./skill-installer-internal";
import {
  MAX_PLATFORM_ACTIVATION_RECORDS,
  parsePlatformActivationState,
  PLATFORM_ACTIVATION_STATE_FILE,
} from "./skill-installer-platform";

const MAX_PLATFORM_ACTIVATION_BYTES = 1024 * 1024;

type SkillIdentity = Pick<Skill, "id" | "name">;

export interface ManagedSkillSymlinkPlatform {
  id: string;
  skillsDir: string;
}

export interface ReconcileManagedSkillSymlinksOptions {
  managedSkillsRoot: string;
  canonicalWorkspaceRoot: string;
  skills: readonly SkillIdentity[];
  platforms: readonly ManagedSkillSymlinkPlatform[];
  injectBeforePublish?: (linkPath: string) => void;
  openActivationFile?: typeof fs.open;
  /**
   * Data root for the three legacy target families (DES-DST-004):
   * data/skills/<id>/…, cache/skill-workspaces/<id>, skills/<variant>/repo.
   * 三类旧托管目标判定所用的数据根。
   */
  dataRoot?: string;
  /** skillId → current library location (post-migration rebinding). */
  libraryTargets?: Readonly<Record<string, string>>;
  /** Scan platform directories for links beyond the activation records. */
  scanUnrecordedLinks?: boolean;
  /**
   * Library roots participating in adoption: a link pointing into any of
   * them is stale once its skill moved to another root (DES-SKL-019).
   * 参与收编的库根：技能移动到别的根后，指向旧根的软链即失效待收编。
   */
  adoptableRootPaths?: readonly string[];
}

export interface ManagedSkillSymlinkReconciliationResult {
  inspected: number;
  rebound: number;
  healthy: number;
  skipped: number;
  failed: number;
}

function emptyResult(): ManagedSkillSymlinkReconciliationResult {
  return { inspected: 0, rebound: 0, healthy: 0, skipped: 0, failed: 0 };
}

function isDirectChild(rootPath: string, candidatePath: string): boolean {
  const root = path.resolve(rootPath);
  const candidate = path.resolve(candidatePath);
  return path.dirname(candidate) === root && candidate !== root;
}

function resolveStoredLinkTarget(
  linkPath: string,
  storedTarget: string,
): string {
  return path.resolve(
    path.isAbsolute(storedTarget)
      ? storedTarget
      : path.join(path.dirname(linkPath), storedTarget),
  );
}

function isLegacyManagedRepoTarget(
  managedSkillsRoot: string,
  targetPath: string,
): boolean {
  return (
    path.basename(targetPath) === "repo" &&
    isDirectChild(managedSkillsRoot, path.dirname(targetPath))
  );
}

function isUnderDirectory(rootPath: string, candidatePath: string): boolean {
  const root = path.resolve(rootPath);
  const candidate = path.resolve(candidatePath);
  const relative = path.relative(root, candidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * Legacy managed target families (DES-DST-004): the classic variant repo,
 * canonical bundles under data/skills/<id>/…, and canonical workspaces under
 * cache/skill-workspaces/<id>. Anything else is never rewritten.
 * 三类旧托管目标：variant repo、data/skills/<id>/… bundle、
 * cache/skill-workspaces/<id> 工作区。其余目标绝不改写。
 */
function isLegacySkillTarget(
  options: Pick<
    ReconcileManagedSkillSymlinksOptions,
    "managedSkillsRoot" | "dataRoot" | "adoptableRootPaths"
  >,
  targetPath: string,
): boolean {
  if (isLegacyManagedRepoTarget(options.managedSkillsRoot, targetPath)) {
    return true;
  }
  // In library mode a link into any participating root adopts on move.
  // 库模式下指向任一参与根的软链在移动时收编。
  for (const rootPath of options.adoptableRootPaths ?? []) {
    if (isUnderDirectory(rootPath, targetPath)) return true;
  }
  const dataRoot = options.dataRoot;
  if (!dataRoot) return false;
  const bundleRoot = path.join(dataRoot, "data", "skills");
  if (isDirectChild(bundleRoot, targetPath) || isUnderDirectory(bundleRoot, targetPath)) {
    return true;
  }
  const workspaceRoot = path.join(dataRoot, "cache", "skill-workspaces");
  return (
    isDirectChild(workspaceRoot, targetPath) ||
    isUnderDirectory(workspaceRoot, targetPath)
  );
}

async function isSafeLibraryTarget(targetPath: string): Promise<boolean> {
  const stats = await fs.lstat(targetPath).catch(() => null);
  const skillStats = await fs
    .lstat(path.join(targetPath, "SKILL.md"))
    .catch(() => null);
  return Boolean(stats?.isDirectory() && skillStats?.isFile());
}

async function readBoundedActivationState(
  skillsDir: string,
  openFile: typeof fs.open,
) {
  const rootStats = await fs.lstat(skillsDir).catch(() => null);
  if (!rootStats?.isDirectory()) return null;
  const statePath = path.join(skillsDir, PLATFORM_ACTIVATION_STATE_FILE);
  const stateStats = await fs.lstat(statePath).catch(() => null);
  if (!stateStats?.isFile()) return null;
  const flags = fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW;
  const handle = await openFile(statePath, flags).catch(() => null);
  if (!handle) return null;
  try {
    const buffer = Buffer.alloc(MAX_PLATFORM_ACTIVATION_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_PLATFORM_ACTIVATION_BYTES) return null;
    const parsed = parsePlatformActivationState(
      buffer.subarray(0, bytesRead).toString("utf8"),
    );
    return Object.keys(parsed).length <= MAX_PLATFORM_ACTIVATION_RECORDS
      ? parsed
      : null;
  } finally {
    await handle.close();
  }
}

async function isSafeCanonicalWorkspace(
  canonicalWorkspaceRoot: string,
  workspacePath: string,
): Promise<boolean> {
  if (!isDirectChild(canonicalWorkspaceRoot, workspacePath)) return false;
  const rootStats = await fs.lstat(canonicalWorkspaceRoot).catch(() => null);
  const workspaceStats = await fs.lstat(workspacePath).catch(() => null);
  const skillFileStats = await fs
    .lstat(path.join(workspacePath, "SKILL.md"))
    .catch(() => null);
  return Boolean(
    rootStats?.isDirectory() &&
    workspaceStats?.isDirectory() &&
    skillFileStats?.isFile(),
  );
}

async function replaceManagedSymlink(input: {
  linkPath: string;
  storedTarget: string;
  workspacePath: string;
  injectBeforePublish?: (linkPath: string) => void;
}): Promise<void> {
  const suffix = `prompthub-rebind-${process.pid}-${randomUUID()}`;
  const stagePath = `${input.linkPath}.${suffix}.stage`;
  let stageExists = false;
  try {
    await fs.symlink(input.workspacePath, stagePath, "dir");
    stageExists = true;
    input.injectBeforePublish?.(input.linkPath);
    if ((await fs.readlink(input.linkPath)) !== input.storedTarget) {
      throw new Error("Managed Skill link changed during reconciliation");
    }
    await fs.rename(stagePath, input.linkPath);
    stageExists = false;
  } finally {
    if (stageExists) await fs.rm(stagePath, { force: true });
  }
}

export async function reconcileManagedSkillSymlinks(
  options: ReconcileManagedSkillSymlinksOptions,
): Promise<ManagedSkillSymlinkReconciliationResult> {
  const result = emptyResult();
  const skillsById = new Map(options.skills.map((skill) => [skill.id, skill]));
  const libraryTargets = options.libraryTargets ?? {};
  for (const platform of options.platforms) {
    const handledLinks = new Set<string>();
    const activations = await readBoundedActivationState(
      platform.skillsDir,
      options.openActivationFile ?? fs.open,
    );
    for (const [activationName, activation] of Object.entries(activations ?? {})) {
      handledLinks.add(activationName);
      result.inspected += 1;
      const skill = skillsById.get(activation.skillId);
      const linkPath = path.join(platform.skillsDir, activationName);
      if (
        !skill ||
        skill.name !== activation.skillName ||
        activationName !== activation.skillName ||
        !isDirectChild(platform.skillsDir, linkPath)
      ) {
        result.skipped += 1;
        continue;
      }
      const linkStats = await fs.lstat(linkPath).catch(() => null);
      if (!linkStats?.isSymbolicLink()) {
        result.skipped += 1;
        continue;
      }
      const storedTarget = await fs.readlink(linkPath).catch(() => null);
      const resolvedTarget = storedTarget
        ? resolveStoredLinkTarget(linkPath, storedTarget)
        : "";
      const isLegacyManagedTarget = Boolean(
        storedTarget && isLegacySkillTarget(options, resolvedTarget),
      );
      if (!isLegacyManagedTarget) {
        try {
          await fs.stat(linkPath);
          result.healthy += 1;
        } catch (error) {
          if (getErrorCode(error) === "ENOENT") result.skipped += 1;
          else result.failed += 1;
        }
        continue;
      }
      // Library mode sends the link to the skill's current library location;
      // baseline keeps the canonical workspace behavior unchanged.
      // 库模式把软链送往技能当前库位置；基线保持 canonical 工作区行为。
      const reboundTarget = libraryTargets[skill.id]
        ?? path.join(options.canonicalWorkspaceRoot, skill.id);
      const targetSafe = libraryTargets[skill.id]
        ? await isSafeLibraryTarget(reboundTarget)
        : await isSafeCanonicalWorkspace(
            options.canonicalWorkspaceRoot,
            reboundTarget,
          );
      if (!targetSafe) {
        result.skipped += 1;
        continue;
      }
      try {
        await replaceManagedSymlink({
          linkPath,
          storedTarget: storedTarget!,
          workspacePath: reboundTarget,
          injectBeforePublish: options.injectBeforePublish,
        });
        result.rebound += 1;
      } catch {
        result.failed += 1;
      }
    }
    if (options.scanUnrecordedLinks) {
      await scanUnrecordedManagedLinks(options, platform, {
        handledLinks,
        skillsById,
        libraryTargets,
        result,
      });
    }
  }
  return result;
}

async function scanUnrecordedManagedLinks(
  options: ReconcileManagedSkillSymlinksOptions,
  platform: ManagedSkillSymlinkPlatform,
  context: {
    handledLinks: Set<string>;
    skillsById: Map<string, SkillIdentity>;
    libraryTargets: Readonly<Record<string, string>>;
    result: ManagedSkillSymlinkReconciliationResult;
  },
): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(platform.skillsDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (context.handledLinks.has(entry.name)) continue;
    if (!entry.isSymbolicLink()) continue;
    const linkPath = path.join(platform.skillsDir, entry.name);
    const storedTarget = await fs.readlink(linkPath).catch(() => null);
    if (!storedTarget) continue;
    const resolvedTarget = resolveStoredLinkTarget(linkPath, storedTarget);
    // Only stale managed targets are adopted; external links never move.
    // 只有命中旧托管路径的软链才被收编；外部软链绝不动。
    if (!isLegacySkillTarget(options, resolvedTarget)) continue;
    const skill = context.skillsById.get(
      [...context.skillsById.values()].find(
        (candidate) => candidate.name === entry.name,
      )?.id ?? "",
    );
    if (!skill) {
      context.result.skipped += 1;
      continue;
    }
    const reboundTarget = context.libraryTargets[skill.id];
    if (!reboundTarget || !(await isSafeLibraryTarget(reboundTarget))) {
      context.result.skipped += 1;
      continue;
    }
    context.result.inspected += 1;
    try {
      await replaceManagedSymlink({
        linkPath,
        storedTarget,
        workspacePath: reboundTarget,
        injectBeforePublish: options.injectBeforePublish,
      });
      context.result.rebound += 1;
    } catch {
      context.result.failed += 1;
    }
  }
}

/**
 * Targeted rebinding for the reconciliation backlog (DES-SKL-008): only the
 * requested skills' stale links move; everything else is left alone.
 * 面向对账待重绑清单的定向重绑（DES-SKL-008）：只动指定技能的旧软链。
 */
export async function rebindSkillLinks(
  skillIds: readonly string[],
  options: ReconcileManagedSkillSymlinksOptions,
): Promise<ManagedSkillSymlinkReconciliationResult> {
  const ids = new Set(skillIds);
  const scoped: ReconcileManagedSkillSymlinksOptions = {
    ...options,
    skills: options.skills.filter((skill) => ids.has(skill.id)),
    scanUnrecordedLinks: true,
  };
  return reconcileManagedSkillSymlinks(scoped);
}
