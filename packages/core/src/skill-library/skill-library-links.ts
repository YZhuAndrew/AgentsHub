import fsp from "node:fs/promises";
import { lstatSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

function pathEntryExists(target: string): boolean {
  try {
    lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

export interface LinkRepoOptions {
  /**
   * Replace an existing real directory at the target. Only call with this
   * flag after a dirty-target guard (or explicit user consent).
   * 仅在脏目标守卫或用户明确同意后置此标志。
   */
  replaceRealDirectory?: boolean;
  /** Test seam: override the staging suffix derivation. */
  stagingDirFactory?: (base: string) => string;
}



/**
 * Atomically point `destinationDir` at `sourceDir` via a directory symlink:
 * create the link under a staging name, rename it into place. A real
 * directory at the target is only replaced with explicit consent; the
 * swap itself never leaves the target missing at rest.
 * 原子地把目标软链到源：先以暂存名创建链接再改名入位。目标是真实目录
 * 时必须显式同意才替换；交换过程不会让目标在磁盘上出现缺失瞬间。
 */
export async function linkRepoToTargetAtomic(
  sourceDir: string,
  destinationDir: string,
  options: LinkRepoOptions = {},
): Promise<void> {
  const suffix = `${process.pid}-${randomUUID()}`;
  const stagingBase = options.stagingDirFactory ?? ((base: string) => `${base}.staging-${suffix}`);
  const stagingDir = stagingBase(destinationDir);
  const backupDir = `${destinationDir}.backup-${suffix}`;

  if (pathEntryExists(destinationDir)) {
    const stats = lstatSync(destinationDir);
    if (!stats.isSymbolicLink() && !options.replaceRealDirectory) {
      throw new Error(
        `Refusing to link over a real directory at ${destinationDir}; confirm before replacing user content`,
      );
    }
  }

  const hadDestination = pathEntryExists(destinationDir);
  try {
    await fsp.symlink(sourceDir, stagingDir, "dir");
    if (hadDestination) {
      await fsp.rename(destinationDir, backupDir);
    }
    await fsp.rename(stagingDir, destinationDir);
    if (hadDestination) {
      // For symlink swaps the backup is itself a symlink or the previous
      // real directory the caller consented to replace.
      await fsp.rm(backupDir, { recursive: true, force: true });
    }
  } catch (error) {
    // Rollback: restore whatever was in place before the failed swap.
    try {
      if (hadDestination && pathEntryExists(backupDir)) {
        if (pathEntryExists(destinationDir)) {
          await fsp.rm(destinationDir, { recursive: true, force: true });
        }
        await fsp.rename(backupDir, destinationDir);
      }
      if (pathEntryExists(stagingDir)) {
        await fsp.rm(stagingDir, { recursive: true, force: true });
      }
    } catch {
      // Best-effort restore; the original error is more informative.
    }
    throw error;
  }
}

/**
 * Whether a symlink target points into one of the pre-library managed
 * locations (canonical bundles, cache workspaces, or the legacy managed
 * skills directory). Only such links are candidates for atomic rebinding;
 * links into user libraries or other tools are never touched.
 * 判断软链目标是否指向库启用前的受管位置（canonical bundle、cache 工作区、
 * 旧受管技能目录）。只有这些才是原子重绑候选；指向用户库或其他工具的
 * 链接绝不触碰。
 */
export function isLegacyManagedLinkTarget(
  target: string,
  userDataRoot: string,
): boolean {
  const resolved = path.resolve(target);
  const root = path.resolve(userDataRoot);
  const rootPrefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!(resolved === root || resolved.startsWith(rootPrefix))) {
    return false;
  }
  const relative = path.relative(root, resolved);
  const segments = relative.split(path.sep);
  const head = segments[0];
  if (head === "data" && segments[1] === "skills") return true;
  if (head === "cache" && segments[1] === "skill-workspaces") return true;
  // Legacy managed containers: <userData>/skills/<variant>/repo
  if (head === "skills" && segments.length >= 3 && segments.at(-1) === "repo") {
    return true;
  }
  return false;
}
