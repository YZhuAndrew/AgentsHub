import fs from "node:fs";
import path from "node:path";

import {
  isSkillLibraryActive,
  readSkillLibraryRootsFromDb,
  resolveSkillLibraryPath,
} from "@agentshub/core";
import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";

let libraryDbAccessor: (() => Database.Database | null) | null = null;

/**
 * Register the raw database handle used for library-mode resolution.
 * Registered once at IPC setup; keeps the long resolver call chains free
 * of extra parameters.
 * 注册用于库模式解析的原始数据库句柄。IPC 装配时注册一次，避免给既有
 * 长调用链增加参数。
 */
export function setSkillLibraryDbAccessor(
  accessor: (() => Database.Database | null) | null,
): void {
  libraryDbAccessor = accessor;
}

function getLibraryDb(): Database.Database | null {
  return libraryDbAccessor?.() ?? null;
}

/** Raw database handle for same-process consumers (settings reads). */
export function getSkillLibraryDb(): Database.Database | null {
  return getLibraryDb();
}

/**
 * Resolve a skill's directory when the skill library is its authority.
 * Returns null for legacy rows, inactive libraries, or unreadable paths so
 * callers fall back to the pre-library behavior unchanged.
 * 在技能库为权威时解析技能目录。旧绑定行、未启用库或不可读路径都返回
 * null，让调用方原样回退到库启用前的行为。
 */
export function resolveLibrarySkillDirectory(skillId: string): string | null {
  const db = getLibraryDb();
  if (!db || !isSkillLibraryActive(db)) return null;
  const row = new SkillLibraryDB(db).getLibraryRowById(skillId);
  if (!row) return null;
  const root = readSkillLibraryRootsFromDb(db).find(
    (candidate) => candidate.id === row.library_root_id,
  );
  if (!root) return null;
  try {
    return resolveSkillLibraryPath(root.path, row.library_path);
  } catch {
    return null;
  }
}

/**
 * Whether an absolute path lives inside any configured library root.
 * Legacy managed containers stay handled by isManagedRepoPath; this check
 * only covers the user-owned library.
 * 判断绝对路径是否位于任一已配置的技能库目录内。旧托管容器仍由
 * isManagedRepoPath 负责；本判定只覆盖用户自有的技能库。
 */
export function isSkillLibraryManagedPath(absolutePath: string): boolean {
  const db = getLibraryDb();
  if (!db || !isSkillLibraryActive(db)) return false;
  const resolved = path.resolve(absolutePath);
  let resolvedReal: string | null = null;
  try {
    resolvedReal = fs.realpathSync(resolved);
  } catch {
    // Non-existent paths can only match lexically.
    // 不存在的路径只能按词法比较。
  }
  return readSkillLibraryRootsFromDb(db).some((root) => {
    // Compare against both the stored path and its realpath: on macOS the
    // temp and home trees sit behind /var -> /private/var symlinks, so a
    // lexical-only comparison would reject valid library paths.
    // 同时比较存储路径与其真实路径：macOS 的临时与用户目录位于
    // /var -> /private/var 软链之后，仅词法比较会误拒合法库路径。
    const candidates = new Set([path.resolve(root.path)]);
    try {
      candidates.add(fs.realpathSync(path.resolve(root.path)));
    } catch {
      // Unresolvable root: only the lexical form can match.
    }
    for (const rootPath of candidates) {
      const rootPrefix = rootPath.endsWith(path.sep)
        ? rootPath
        : `${rootPath}${path.sep}`;
      for (const candidate of resolvedReal ? [resolved, resolvedReal] : [resolved]) {
        if (candidate === rootPath || candidate.startsWith(rootPrefix)) {
          return true;
        }
      }
    }
    return false;
  });
}
