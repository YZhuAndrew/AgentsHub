import path from "node:path";

import { getCacheDir, getDataDir } from "@agentshub/core";
import type { Skill } from "@agentshub/shared/types";

import { SkillDB } from "../database/skill";
import Database from "../database/sqlite";
import {
  isSkillLibraryActive,
  readSkillLibraryRootsFromDb,
  resolveSkillLibraryPath,
} from "@agentshub/core";
import { SkillLibraryDB } from "@agentshub/db";
import { getSupportedPlatforms } from "./skill-installer-platform";
import { getPlatformSkillsDir } from "./skill-installer-utils";
import {
  reconcileManagedSkillSymlinks,
  type ManagedSkillSymlinkPlatform,
  type ManagedSkillSymlinkReconciliationResult,
} from "./skill-platform-symlink-reconciliation";

type SkillIdentity = Pick<Skill, "id" | "name">;

export interface ManagedSkillSymlinkStartupDependencies {
  getManagedSkillsRoot(): string;
  getCanonicalWorkspaceRoot(): string;
  getSkills(database: Database.Database): readonly SkillIdentity[];
  getPlatforms(): readonly ManagedSkillSymlinkPlatform[];
  reconcile: typeof reconcileManagedSkillSymlinks;
  info(message: string): void;
  warn(message: string, error?: unknown): void;
}

function createDefaultDependencies(): ManagedSkillSymlinkStartupDependencies {
  return {
    getManagedSkillsRoot: () => path.join(getDataDir(), "skills"),
    getCanonicalWorkspaceRoot: () =>
      path.join(getCacheDir(), "skill-workspaces"),
    getSkills: (database) => new SkillDB(database).getAll(),
    getPlatforms: () =>
      getSupportedPlatforms().map((platform) => ({
        id: platform.id,
        skillsDir: getPlatformSkillsDir(platform),
      })),
    reconcile: reconcileManagedSkillSymlinks,
    info: (message) => console.info(message),
    warn: (message, error) => console.warn(message, error),
  };
}

export async function reconcileManagedSkillSymlinksOnStartup(
  database: Database.Database,
  dependencies = createDefaultDependencies(),
): Promise<ManagedSkillSymlinkReconciliationResult> {
  try {
    // Library mode widens the reconciliation: the three legacy target
    // families become adoptable and every library row supplies its target
    // (DES-DST-004). 基线行为保持不变，库启用后扩展扫描与目标表。
    // Startup databases can be narrow test doubles; library detection is
    // best-effort and never breaks reconciliation.
    // 启动库可能是精简测试替身；库检测尽力而为，绝不阻断对账。
    const libraryActive = (() => {
      try {
        return isSkillLibraryActive(database);
      } catch {
        return false;
      }
    })();
    const libraryRows = libraryActive
      ? new SkillLibraryDB(database).listLibraryRows()
      : [];
    const roots = libraryActive ? readSkillLibraryRootsFromDb(database) : [];
    const libraryTargets: Record<string, string> = {};
    for (const row of libraryRows) {
      const root = roots.find((candidate) => candidate.id === row.library_root_id);
      if (!root || !row.library_path) continue;
      try {
        libraryTargets[row.id] = resolveSkillLibraryPath(root.path, row.library_path);
      } catch {
        // Unresolvable rows keep their links untouched.
      }
    }
    const result = await dependencies.reconcile({
      managedSkillsRoot: dependencies.getManagedSkillsRoot(),
      canonicalWorkspaceRoot: dependencies.getCanonicalWorkspaceRoot(),
      skills: dependencies.getSkills(database),
      platforms: dependencies.getPlatforms(),
      ...(libraryActive
        ? {
            dataRoot: getDataDir(),
            libraryTargets,
            scanUnrecordedLinks: true,
          }
        : {}),
    });
    if (result.rebound > 0) {
      dependencies.info(
        `[startup] Rebound ${result.rebound} AgentsHub-managed Skill symlink(s) to canonical workspaces`,
      );
    }
    if (result.failed > 0) {
      dependencies.warn(
        `[startup] Failed to reconcile ${result.failed} AgentsHub-managed Skill symlink(s)`,
      );
    }
    return result;
  } catch (error) {
    dependencies.warn(
      "[startup] Managed Skill symlink reconciliation failed; existing links were preserved:",
      error,
    );
    return { inspected: 0, rebound: 0, healthy: 0, skipped: 0, failed: 1 };
  }
}
