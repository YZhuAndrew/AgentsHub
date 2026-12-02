import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";
import { getUserDataPath, runSkillLibraryMigration } from "@agentshub/core";

import {
  readSkillLibraryMigrationJournal,
  skillLibraryMigrationJournalPath,
} from "@agentshub/core";
import {
  createUpgradeDataSnapshot,
} from "./upgrade-backup";
import { getDatabasePath } from "../runtime-paths";
import { getSupportedPlatforms } from "./skill-installer-platform";
import { getPlatformSkillsDir } from "./skill-installer-utils";
import {
  reconcileManagedSkillSymlinks,
  type ManagedSkillSymlinkReconciliationResult,
} from "./skill-platform-symlink-reconciliation";
import {
  isSkillLibraryActiveInDatabase,
  resolveLibrarySkillDirectory,
} from "./skill-library-resolve";
import { readSkillLibraryRoots } from "./skill-library-settings";

const APP_VERSION_FALLBACK = "0.0.0-migration";

export interface SkillLibraryMigrationDeps {
  createDatabaseSafetyPoint: typeof import("@agentshub/db").createDatabaseSafetyPoint;
  createUpgradeDataSnapshot: typeof createUpgradeDataSnapshot;
  reconcileSymlinks: (options: Parameters<
    typeof reconcileManagedSkillSymlinks
  >[0]) => Promise<ManagedSkillSymlinkReconciliationResult>;
  appVersion?: string;
  /**
   * Platform skills directories holding symlinks to capture. Defaults to
   * every supported platform plus the shared agent skills dir.
   * 记录软链的平台技能目录；缺省取全部支持平台加共享 agent 目录。
   */
  platformSkillDirs?: readonly string[];
}

export interface SkillLibraryMigrationStatus {
  /** Journal state: absent until the first run starts. */
  journalStatus: "in-progress" | "completed" | "rolled-back" | null;
  migrationState: string | null;
  libraryActive: boolean;
  canResume: boolean;
  pendingBundles: number;
  pendingBytes: number;
  roots: Array<{ id: string; name: string; path: string; isDefault: boolean }>;
}

function listPendingBundles(dataRoot: string): { count: number; bytes: number } {
  const bundlesDir = path.join(dataRoot, "skills");
  if (!fs.existsSync(bundlesDir)) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        count += 1;
        try {
          bytes += fs.statSync(full).size;
        } catch {
          // Size is advisory; unreadable files do not block the wizard.
        }
      }
    }
  };
  walk(bundlesDir);
  return { count, bytes };
}

/** Wizard-facing status: journal state plus pending volume. */
export function getSkillLibraryMigrationStatus(
  db: Database.Database,
): SkillLibraryMigrationStatus {
  // The journal and the bundles both live under the data root
  // (data/operations, data/skills) exactly as the core migration writes them.
  // 日志与 bundle 都在数据根下（data/operations、data/skills），与核心
  // 迁移的写法一致。
  const migrationDataRoot = path.join(getUserDataPath(), "data");
  const journal = (() => {
    try {
      return readSkillLibraryMigrationJournal(migrationDataRoot);
    } catch {
      // Corrupted journals surface through the migration call, not here.
      // 损坏的日志在真正迁移时报错，这里只报告状态。
      return { status: "corrupted" as const };
    }
  })();
  const stateRow = db
    .prepare("SELECT value FROM settings WHERE key = 'skillLibraryMigrationState'")
    .get() as { value: string } | undefined;
  const pending = listPendingBundles(migrationDataRoot);
  const migrationState = stateRow
    ? (() => {
        try {
          return JSON.parse(stateRow.value) as string;
        } catch {
          return null;
        }
      })()
    : null;
  return {
    journalStatus:
      journal === null
        ? null
        : "status" in journal && journal.status === "corrupted"
          ? "in-progress"
          : journal.status,
    migrationState,
    libraryActive: isSkillLibraryActiveInDatabase(getDatabasePath()),
    canResume:
      journal !== null &&
      "status" in journal &&
      journal.status === "in-progress",
    pendingBundles: pending.count,
    pendingBytes: pending.bytes,
    roots: readSkillLibraryRoots(db).map((root) => ({
      id: root.id,
      name: root.label ?? path.basename(root.path),
      path: root.path,
      isDefault: false,
    })),
  };
}

function capturePlatformSymlinks(
  platformSkillDirs: readonly string[],
): Record<string, string> {
  // Platform skill dirs carry symlinks that will dangle after the move; the
  // journal keeps their old targets for rollback (DES-DST-005).
  // 平台目录软链在迁移后会悬空；日志记录旧目标供回滚（DES-DST-005）。
  const links: Record<string, string> = {};
  for (const platformRoot of platformSkillDirs) {
    collectLinksRecursive(platformRoot, links);
  }
  return links;
}

function collectLinksRecursive(
  dir: string,
  links: Record<string, string>,
): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      try {
        links[full] = fs.readlinkSync(full);
      } catch {
        // Unreadable links cannot be restored anyway; skip silently.
      }
    } else if (entry.isDirectory() && !entry.name.startsWith(".")) {
      collectLinksRecursive(full, links);
    }
  }
}

/**
 * Wizard-triggered one-time migration (DES-DST-003/005): safety points
 * first (fail closed), then the core migration, then a single symlink
 * rebinding pass.
 * 向导触发的一次性迁移（DES-DST-003/005）：先安全点（失败即拒），再核心
 * 迁移，最后统一重绑软链。
 */
export async function migrateToSkillLibrary(
  db: Database.Database,
  targetRootId: string,
  deps: SkillLibraryMigrationDeps,
): Promise<{
  status: string;
  migrated: number;
  bound: number;
  conflicted: number;
  total: number;
  conflicts: Array<{ skillId: string; name: string; targetPath: string }>;
}> {
  const root = readSkillLibraryRoots(db).find(
    (candidate) => candidate.id === targetRootId,
  );
  if (!root) {
    throw new Error(
      `skill library migration requires a valid target root id, got: ${targetRootId}`,
    );
  }
  const userDataPath = getUserDataPath();
  // Safety point BEFORE the journal exists: a failed safety point means the
  // migration never starts (DES-DST-005).
  // 安全点必须先于日志创建：安全点失败则迁移根本不开始（DES-DST-005）。
  const databasePath = getDatabasePath();
  let safetyPoint;
  try {
    safetyPoint = deps.createDatabaseSafetyPoint(databasePath, "pre-migration");
  } catch (error) {
    throw new Error(
      `skill library migration aborted: database safety point failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  try {
    await deps.createUpgradeDataSnapshot(userDataPath, {
      fromVersion: deps.appVersion ?? APP_VERSION_FALLBACK,
    });
  } catch (error) {
    throw new Error(
      `skill library migration aborted: data safety snapshot failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  void safetyPoint;

  // Capture platform symlinks into the journal before any move. The
  // initial journal must sit where the core migration reads it: under the
  // data root. 初始日志必须写在核心迁移读取的位置：数据根之下。
  const migrationDataRoot = path.join(userDataPath, "data");
  const journalPath = skillLibraryMigrationJournalPath(migrationDataRoot);
  const platformSkillDirs =
    deps.platformSkillDirs ?? defaultPlatformSkillDirs();
  const links = capturePlatformSymlinks(platformSkillDirs);
  if (!fs.existsSync(journalPath)) {
    const journalDir = path.dirname(journalPath);
    fs.mkdirSync(journalDir, { recursive: true });
    fs.writeFileSync(
      journalPath,
      JSON.stringify({
        version: 1,
        status: "in-progress",
        targetRootId,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        skills: {},
        links,
      }),
    );
  }

  const result = await runSkillLibraryMigration({
    dataRoot: path.join(userDataPath, "data"),
    targetRoot: root.path,
    targetRootId: root.id,
    db,
  });

  // One rebinding pass right after the skill files landed (DES-DST-004).
  await deps.reconcileSymlinks({
    managedSkillsRoot: path.join(userDataPath, "data", "skills"),
    canonicalWorkspaceRoot: path.join(userDataPath, "cache", "skill-workspaces"),
    skills: new SkillLibraryDB(db)
      .listLibraryRows()
      .map((row) => ({ id: row.id, name: row.name })),
    platforms: platformSkillDirsForRebind(platformSkillDirs),
    dataRoot: userDataPath,
    libraryTargets: libraryTargetsForRows(db, root.path),
    scanUnrecordedLinks: true,
  });
  return result;
}

function defaultPlatformSkillDirs(): string[] {
  const dirs: string[] = [];
  try {
    for (const platform of getSupportedPlatforms()) {
      dirs.push(getPlatformSkillsDir(platform));
    }
  } catch {
    // Platform discovery is advisory; the shared dir below still captures.
  }
  dirs.push(getSharedAgentSkillsDir());
  return dirs;
}

function platformSkillDirsForRebind(
  platformSkillDirs: readonly string[],
): Array<{ id: string; skillsDir: string }> {
  return platformSkillDirs.map((skillsDir, index) => ({
    id: `platform-${index}`,
    skillsDir,
  }));
}

/** The shared agent skills directory (~/.agents/skills). */
function getSharedAgentSkillsDir(): string {
  return path.join(os.homedir(), ".agents", "skills");
}

function libraryTargetsForRows(
  db: Database.Database,
  fallbackRootPath: string,
): Record<string, string> {
  const targets: Record<string, string> = {};
  for (const row of new SkillLibraryDB(db).listLibraryRows()) {
    if (!row.library_path) continue;
    try {
      targets[row.id] = resolveLibrarySkillDirectory(row.id)
        ?? path.join(fallbackRootPath, ...row.library_path.split("/"));
    } catch {
      // Unresolvable rows stay out of the target map; their links remain.
    }
  }
  return targets;
}

/**
 * Startup resume: an interrupted migration finishes before skill operations
 * open. A corrupted journal or a missing target root defers to the wizard
 * instead of guessing.
 * 启动续跑：中断的迁移在技能操作开放前完成。日志损坏或目标目录缺失时
 * 交由向导处理，不做猜测。
 */
export async function resumeSkillLibraryMigrationOnStartup(
  db: Database.Database,
  deps: SkillLibraryMigrationDeps,
): Promise<{ resumed: boolean; reason?: string }> {
  let journal;
  try {
    journal = readSkillLibraryMigrationJournal(
      path.join(getUserDataPath(), "data"),
    );
  } catch (error) {
    return {
      resumed: false,
      reason: `journal unreadable: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  if (!journal || journal.status !== "in-progress") return { resumed: false };
  const root = readSkillLibraryRoots(db).find(
    (candidate) => candidate.id === journal.targetRootId,
  );
  if (!root) {
    return { resumed: false, reason: "target root no longer configured" };
  }
  await migrateToSkillLibrary(db, journal.targetRootId, deps);
  return { resumed: true };
}

export interface SkillLibraryRollbackResult {
  restoredLinks: number;
  restoredRows: number;
}

/**
 * Roll back a completed migration to the bundle world (DES-DST-005): every
 * migrated row detaches from its library binding and points back at its
 * untouched `data/skills` bundle, recorded platform links are restored
 * verbatim, and the migration state clears so the pre-library behavior
 * (and an older app build) takes over again.
 * 把已完成的迁移回滚到 bundle 世界（DES-DST-005）：迁移行解除库绑定并
 * 指回未动过的 data/skills bundle，日志记录的平台软链按原样恢复，迁移
 * 状态清空，库启用前行为（及旧版应用）重新接管。
 */
export async function rollbackSkillLibraryMigration(
  db: Database.Database,
  deps: SkillLibraryMigrationDeps,
): Promise<SkillLibraryRollbackResult> {
  const userDataPath = getUserDataPath();
  const journal = readSkillLibraryMigrationJournal(
    path.join(userDataPath, "data"),
  );
  if (!journal) {
    throw new Error("rollback requires a skill-library migration journal");
  }

  const migratedIds = Object.keys(journal.skills);
  const bundlesDir = path.join(userDataPath, "data", "skills");
  const update = db.prepare(
    `UPDATE skills
     SET library_root_id = NULL, library_path = NULL, library_state = NULL,
         repo_kind = NULL, repo_path = NULL, local_repo_path = ?
     WHERE id = ?`,
  );
  let restoredRows = 0;
  db.transaction(() => {
    for (const skillId of migratedIds) {
      const bundleDir = path.join(bundlesDir, skillId, "files");
      if (!fs.existsSync(bundleDir)) continue;
      restoredRows += Number(update.run(bundleDir, skillId).changes);
    }
    db.run("DELETE FROM settings WHERE key = 'skillLibraryMigrationState'");
  })();

  let restoredLinks = 0;
  for (const [linkPath, oldTarget] of Object.entries(journal.links)) {
    try {
      const stats = await fs.promises.lstat(linkPath).catch(() => null);
      if (!stats?.isSymbolicLink()) continue;
      // Already pointing at the recorded target: the link is restored and
      // does not count again (rollback stays idempotent).
      // 已指向记录目标即视为已恢复，不再计数（回滚保持幂等）。
      if ((await fs.promises.readlink(linkPath)) === oldTarget) continue;
      await fs.promises.unlink(linkPath);
      await fs.promises.symlink(oldTarget, linkPath, "dir");
      restoredLinks += 1;
    } catch (error) {
      console.error(
        `skill-library rollback failed to restore link ${linkPath}:`,
        error,
      );
    }
  }

  journal.status = "rolled-back";
  const journalPath = skillLibraryMigrationJournalPath(
    path.join(userDataPath, "data"),
  );
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  void deps;
  return { restoredLinks, restoredRows };
}
