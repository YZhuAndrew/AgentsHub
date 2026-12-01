import fs from "node:fs";
import path from "node:path";

export {
  createSkillPackageIgnoreMatcher,
} from "@agentshub/shared/utils/skill-package-policy";
export {
  loadSkillPackageIgnoreMatcher,
  isInternalSkillRepoEntry,
} from "../cli/skill/paths";

/** Disposition of one symbolic link inside a skill directory. */
export type SkillSymlinkDisposition = "internal" | "escaping" | "dangling";

/**
 * Classify one symlink inside `skillDir` with the same containment
 * semantics as the storage inventory: internal (resolves inside the skill
 * directory), escaping (resolves outside), dangling (target missing).
 * Other resolution errors propagate — silently calling them dangling would
 * hide real filesystem problems.
 * 用与存储清单相同的包含语义分类技能目录内的符号链接；其余解析错误向上
 * 抛出——静默当作悬空会掩盖真实文件系统问题。
 */
export function classifySkillSymlink(
  linkPath: string,
  skillDir: string,
): { disposition: SkillSymlinkDisposition; resolvedPath: string | null } {
  const resolvedRoot = fs.realpathSync(skillDir);
  try {
    const resolved = fs.realpathSync(linkPath);
    const relative = path.relative(resolvedRoot, resolved);
    const internal =
      !relative.startsWith("..") && !path.isAbsolute(relative);
    return {
      disposition: internal ? "internal" : "escaping",
      resolvedPath: resolved,
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return { disposition: "dangling", resolvedPath: null };
    }
    throw error;
  }
}

/**
 * Copy a skill directory honoring the unified ignore rules and symlink
 * disposition: ignored entries are skipped; internal symlinks are copied
 * as their target content; escaping and dangling links are skipped and
 * reported so the caller can surface one warning per disposition.
 * 复制技能目录：统一忽略规则 + 符号链接处置——内部链接复制目标内容，
 * 逃逸与悬空链接跳过并逐项告警返回。
 */
export function copySkillDirectoryWithIgnore(
  sourceDir: string,
  targetDir: string,
  shouldIgnore: (relativePath: string) => boolean,
  options: {
    copyFile?: (from: string, to: string) => void;
    onSymlinkSkipped?: (
      relativePath: string,
      disposition: SkillSymlinkDisposition,
    ) => void;
  } = {},
): { copiedFiles: number; symlinkWarnings: Array<{ relativePath: string; disposition: SkillSymlinkDisposition }> } {
  const copyFile = options.copyFile ?? ((from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  });
  const symlinkWarnings: Array<{
    relativePath: string;
    disposition: SkillSymlinkDisposition;
  }> = [];
  let copiedFiles = 0;

  const walk = (current: string, relativePrefix: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const relative = relativePrefix
        ? `${relativePrefix}/${entry.name}`
        : entry.name;
      if (shouldIgnore(relative)) continue;
      const from = path.join(current, entry.name);
      const to = path.join(targetDir, ...relative.split("/"));
      if (entry.isSymbolicLink()) {
        const { disposition } = classifySkillSymlink(from, sourceDir);
        if (disposition === "internal") {
          copyFile(from, to);
          copiedFiles += 1;
        } else {
          symlinkWarnings.push({ relativePath: relative, disposition });
          options.onSymlinkSkipped?.(relative, disposition);
        }
        continue;
      }
      if (entry.isDirectory()) {
        walk(from, relative);
        continue;
      }
      if (entry.isFile()) {
        copyFile(from, to);
        copiedFiles += 1;
      }
    }
  };

  walk(sourceDir, "");
  return { copiedFiles, symlinkWarnings };
}
import type { Database } from "@agentshub/db";

/**
 * Library-mode same-name mutex: when several enabled library skills share
 * one name, distributing any of them would make tools load an ambiguous
 * set. Disabled siblings opt out, freeing the name. No-op while the
 * library is inactive or the skill is not library-bound.
 * 库模式同名互斥：多个未停用库技能同名时分发会让工具加载歧义集合；停用
 * 其余即释放名字。库未激活或技能未绑库时空操作。
 */
interface NameConflictDb {
  prepare(sql: string): {
    get(...args: unknown[]): unknown;
    all(...args: unknown[]): unknown[];
  };
}

export async function assertNoSameNameConflict(
  db: NameConflictDb,
  skillId: string,
  skillName: string,
): Promise<void> {
  const stateRow = db
    .prepare(
      "SELECT value FROM settings WHERE key = 'skillLibraryMigrationState'",
    )
    .get() as { value: string } | undefined;
  if (!stateRow || stateRow.value !== JSON.stringify("completed")) return;
  const rootsRow = db
    .prepare("SELECT value FROM settings WHERE key = 'skillLibraryRoots'")
    .get() as { value: string } | undefined;
  if (!rootsRow) return;
  try {
    if ((JSON.parse(rootsRow.value) as unknown[]).length === 0) return;
  } catch {
    return;
  }
  const rows = db
    .prepare(
      `SELECT id FROM skills
       WHERE name = ? AND library_root_id IS NOT NULL
         AND (library_disabled IS NULL OR library_disabled = 0)`,
    )
    .all(skillName) as Array<{ id: string }>;
  const others = rows.filter((row) => row.id !== skillId);
  if (others.length === 0) return;
  throw new Error(
    `NAME_CONFLICT: "${skillName}" is shared by ${others.length + 1} enabled library skills; disable the others before distributing`,
  );
}
