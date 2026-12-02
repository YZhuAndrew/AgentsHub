import {
  createDatabaseSafetyPoint,
  type Database,
} from "@agentshub/db";

import {
  resumeSkillLibraryMigrationOnStartup,
  type SkillLibraryMigrationDeps,
} from "./skill-library-migration-service";
import { resumeSkillLibraryMovesOnStartup } from "./skill-library-move-service";
import { rescanSkillLibrary } from "./skill-library-settings";
import { reconcileManagedSkillSymlinks } from "./skill-platform-symlink-reconciliation";
import { createUpgradeDataSnapshot } from "./upgrade-backup";

export interface SkillLibraryStartupTaskLogger {
  logStartupEvent(entry: Record<string, unknown>): void;
}

async function withIsolatedDatabase<T>(
  userDataPath: string,
  run: (database: Database.Database) => Promise<T>,
): Promise<T | null> {
  // Lazy imports avoid a cycle with the database module at startup.
  // 惰性引入避免启动期与数据库模块成环。
  const { initDatabase, closeDatabase } = await import("../database");
  // The wrapper resolves the canonical database path from the pinned
  // runtime paths; tests pin them to the temp root (runbook rule 3).
  // 包装器按钉住的运行期路径解析规范库路径；测试钉在临时根（手册规则 3）。
  const database = initDatabase() as unknown as Database.Database;
  try {
    return await run(database);
  } finally {
    closeDatabase();
  }
}

/**
 * Post-rebuild index refresh: after a catalog rebuild the library-owned
 * tables come from the pre-rebuild database, so the directory wins with one
 * incremental rescan (DES-DST-002).
 * 目录重建后的索引刷新：重建后技能自有表来自重建前数据库，用一次增量
 * 重扫让目录重新成为准绳（DES-DST-002）。
 */
export async function rescanSkillLibraryAfterRebuild(
  userDataPath: string,
  logger: SkillLibraryStartupTaskLogger,
): Promise<void> {
  try {
    await withIsolatedDatabase(userDataPath, (database) => {
      rescanSkillLibrary(database);
      return Promise.resolve();
    });
  } catch (error) {
    logger.logStartupEvent({
      event: "startup:skill_library_rescan_failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function migrationDeps(): SkillLibraryMigrationDeps {
  return {
    createDatabaseSafetyPoint,
    createUpgradeDataSnapshot,
    reconcileSymlinks: (options) => reconcileManagedSkillSymlinks(options),
  };
}

/**
 * Interrupted one-time migration resumes before skill operations open
 * (DES-DST-003); interrupted cross-volume moves finish the same way
 * (DES-SKL-019). Failures never block startup.
 * 中断的一次性迁移与跨卷移动在技能操作开放前续跑（DES-DST-003、
 * DES-SKL-019）。失败不阻断启动。
 */
export async function resumeSkillLibraryStartupWork(
  userDataPath: string,
  logger: SkillLibraryStartupTaskLogger,
): Promise<void> {
  await withIsolatedDatabase(userDataPath, async (database) => {
    try {
      const moved = await resumeSkillLibraryMovesOnStartup(database);
      if (moved.completed + moved.discarded > 0) {
        logger.logStartupEvent({
          event: "startup:skill_library_moves_recovered",
          ...moved,
        });
      }
    } catch (error) {
      logger.logStartupEvent({
        event: "startup:skill_library_moves_recovered_failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
    try {
      const migration = await resumeSkillLibraryMigrationOnStartup(
        database,
        migrationDeps(),
      );
      if (migration.resumed) {
        logger.logStartupEvent({
          event: "startup:skill_library_migration_resumed",
        });
      } else if (migration.reason) {
        logger.logStartupEvent({
          event: "startup:skill_library_migration_resume_deferred",
          reason: migration.reason,
        });
      }
    } catch (error) {
      logger.logStartupEvent({
        event: "startup:skill_library_migration_resume_failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
