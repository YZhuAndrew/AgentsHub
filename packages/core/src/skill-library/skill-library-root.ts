import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";
import type { SkillLibraryMigrationState, SkillLibraryRoot } from "@agentshub/shared/types";
import { SKILL_LIBRARY_MIGRATION_STATE_KEY } from "@agentshub/shared/types/settings";
import { normalizeSkillLibraryRoots } from "@agentshub/shared/utils/skill-library-roots";

/** Stable rejection codes surfaced to the renderer for i18n. */
export type SkillLibraryRootErrorCode =
  | "relative-path"
  | "null-byte"
  | "missing"
  | "not-directory"
  | "not-writable"
  | "inside-data-root"
  | "platform-conflict"
  | "library-conflict";

export type SkillLibraryRootValidationResult =
  | { valid: true }
  | { valid: false; errorCode: SkillLibraryRootErrorCode; detail: string };

export interface SkillLibraryRootValidationContext {
  /** The AgentsHub data root (data/config/secrets parent); library roots must not overlap it. */
  dataRoot: string;
  /** Absolute platform skills directories; library roots must not overlap them. */
  platformSkillDirs: readonly string[];
  /** Optional platform id per directory, used for conflict diagnostics. */
  platformNames?: ReadonlyMap<string, string>;
}

export class SkillLibraryPathError extends Error {
  readonly code:
    | "relative-path"
    | "null-byte"
    | "traversal"
    | "symlink"
    | "missing";

  constructor(
    code:
      | "relative-path"
      | "null-byte"
      | "traversal"
      | "symlink"
      | "missing",
    message: string,
  ) {
    super(message);
    this.name = "SkillLibraryPathError";
    this.code = code;
  }
}

function isCaseInsensitiveFs(): boolean {
  return process.platform === "darwin" || process.platform === "win32";
}

function normalizeForCompare(absolutePath: string): string {
  const resolved = path.resolve(absolutePath);
  return isCaseInsensitiveFs() ? resolved.toLowerCase() : resolved;
}

function isSameOrWithin(candidate: string, target: string): boolean {
  const a = normalizeForCompare(candidate);
  const b = normalizeForCompare(target);
  if (a === b) return true;
  const bPrefix = b.endsWith(path.sep) ? b : `${b}${path.sep}`;
  return a.startsWith(bPrefix);
}

function overlaps(candidate: string, target: string): boolean {
  return isSameOrWithin(candidate, target) || isSameOrWithin(target, candidate);
}

function rejectNullByte(value: string, label: string): void {
  if (value.includes("\0")) {
    throw new SkillLibraryPathError(
      "null-byte",
      `${label} contains a null byte`,
    );
  }
}

/** Expand a leading `~` to the user's home directory; leaves other paths untouched. */
export function expandSkillLibraryUserPath(candidate: string): string {
  if (candidate === "~") return os.homedir();
  const sep = candidate[1];
  if (candidate.startsWith("~") && (sep === "/" || sep === path.sep)) {
    return path.join(os.homedir(), candidate.slice(2));
  }
  return candidate;
}

function assertAbsolute(candidate: string): string {
  rejectNullByte(candidate, "Skill library root");
  if (!path.isAbsolute(candidate)) {
    throw new SkillLibraryPathError(
      "relative-path",
      `Skill library root must be an absolute path, received "${candidate}"`,
    );
  }
  return path.resolve(candidate);
}

function containsParentSegment(candidate: string): boolean {
  return candidate
    .split(/[\\/]+/)
    .some((segment) => segment === "..");
}

/**
 * Validate a candidate skill library root directory against safety rules.
 * Pure with respect to `existingRoots`: rejection never mutates the list.
 */
export function validateSkillLibraryRoot(
  candidate: string,
  existingRoots: readonly Pick<SkillLibraryRoot, "id" | "path">[],
  context: SkillLibraryRootValidationContext,
): SkillLibraryRootValidationResult {
  let absolute: string;
  try {
    absolute = assertAbsolute(expandSkillLibraryUserPath(candidate));
    if (containsParentSegment(candidate)) {
      throw new SkillLibraryPathError(
        "relative-path",
        `Skill library root must not contain ".." segments, received "${candidate}"`,
      );
    }
  } catch (error) {
    if (error instanceof SkillLibraryPathError) {
      return {
        valid: false,
        errorCode: error.code === "null-byte" ? "null-byte" : "relative-path",
        detail: error.message,
      };
    }
    throw error;
  }

  const normalizedDataRoot = normalizeForCompare(
    expandSkillLibraryUserPath(context.dataRoot),
  );
  if (overlaps(absolute, normalizedDataRoot)) {
    return {
      valid: false,
      errorCode: "inside-data-root",
      detail: `Skill library root must not overlap the AgentsHub data root (${context.dataRoot})`,
    };
  }

  for (const platformDir of context.platformSkillDirs) {
    if (overlaps(absolute, platformDir)) {
      const platformId = context.platformNames?.get(platformDir);
      return {
        valid: false,
        errorCode: "platform-conflict",
        detail: platformId
          ? `Skill library root must not overlap the ${platformId} skills directory (${platformDir})`
          : `Skill library root must not overlap the platform skills directory (${platformDir})`,
      };
    }
  }

  for (const root of existingRoots) {
    if (overlaps(absolute, expandSkillLibraryUserPath(root.path))) {
      return {
        valid: false,
        errorCode: "library-conflict",
        detail: `Skill library root must not overlap the existing library root ${root.id} (${root.path})`,
      };
    }
  }

  let stats: fs.Stats;
  try {
    stats = fs.statSync(absolute);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return {
        valid: false,
        errorCode: "missing",
        detail: `Skill library root does not exist: ${absolute}`,
      };
    }
    throw error;
  }
  if (!stats.isDirectory()) {
    return {
      valid: false,
      errorCode: "not-directory",
      detail: `Skill library root is not a directory: ${absolute}`,
    };
  }
  try {
    fs.accessSync(absolute, fs.constants.W_OK);
  } catch {
    return {
      valid: false,
      errorCode: "not-writable",
      detail: `Skill library root is not writable: ${absolute}`,
    };
  }

  return { valid: true };
}

function assertLibraryRelativePath(relativePath: string): string[] {
  rejectNullByte(relativePath, "Skill library path");
  if (relativePath.length === 0) {
    throw new SkillLibraryPathError(
      "relative-path",
      "Skill library path must not be empty",
    );
  }
  if (path.isAbsolute(relativePath)) {
    throw new SkillLibraryPathError(
      "traversal",
      `Skill library path must be relative, received "${relativePath}"`,
    );
  }
  const segments = relativePath.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new SkillLibraryPathError(
        "traversal",
        `Skill library path contains an unsafe segment: "${relativePath}"`,
      );
    }
  }
  return segments;
}

/**
 * Resolve a stored library-relative path to an absolute path inside `root`.
 * The check is lexical per segment plus a final-component lstat so a skill
 * directory that was swapped for a symlink is rejected instead of followed.
 */
export function resolveSkillLibraryPath(
  root: string,
  relativePath: string,
): string {
  const segments = assertLibraryRelativePath(relativePath);
  const resolvedRoot = path.resolve(expandSkillLibraryUserPath(root));
  const resolved = path.join(resolvedRoot, ...segments);
  const resolvedRootPrefix = isCaseInsensitiveFs()
    ? resolvedRoot.toLowerCase()
    : resolvedRoot;
  const resolvedCompare = isCaseInsensitiveFs()
    ? resolved.toLowerCase()
    : resolved;
  if (
    resolvedCompare !== resolvedRootPrefix &&
    !resolvedCompare.startsWith(`${resolvedRootPrefix}${path.sep}`)
  ) {
    throw new SkillLibraryPathError(
      "traversal",
      `Skill library path escapes the library root: "${relativePath}"`,
    );
  }
  let stats: fs.Stats;
  try {
    stats = fs.lstatSync(resolved);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      throw new SkillLibraryPathError(
        "missing",
        `Skill library path does not exist: "${relativePath}"`,
      );
    }
    throw error;
  }
  if (stats.isSymbolicLink()) {
    throw new SkillLibraryPathError(
      "symlink",
      `Skill library path is a symbolic link: "${relativePath}"`,
    );
  }
  return resolved;
}

/**
 * Compute the `/`-separated library-relative path for an absolute path.
 * Returns "" for the root itself; throws when the path is outside the root.
 */
export function skillLibraryRelativePath(
  root: string,
  absolutePath: string,
): string {
  rejectNullByte(absolutePath, "Skill library absolute path");
  const resolvedRoot = path.resolve(expandSkillLibraryUserPath(root));
  const resolved = path.resolve(absolutePath);
  const relative = path.relative(resolvedRoot, resolved);
  if (relative === "" ) return "";
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new SkillLibraryPathError(
      "traversal",
      `Path "${absolutePath}" is outside the skill library root "${resolvedRoot}"`,
    );
  }
  return relative.split(path.sep).join("/");
}

function readSettingsValue(db: Database.Database, key: string): unknown {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  if (!row) return undefined;
  try {
    return JSON.parse(row.value);
  } catch {
    return undefined;
  }
}

/** Read and normalize the persisted skill library root list. */
export function readSkillLibraryRootsFromDb(
  db: Database.Database,
): SkillLibraryRoot[] {
  return normalizeSkillLibraryRoots(readSettingsValue(db, "skillLibraryRoots"));
}

/**
 * Whether the externally-owned skill library is the active authority:
 * at least one root configured AND the one-time migration completed.
 * Until then the canonical bundle paths remain in charge so pre-migration
 * behavior and rollback stay intact.
 * 技能库是否为当前权威：至少一个目录已配置且一次性迁移已完成。在此之前
 * 仍由 canonical bundle 路径负责，保证迁移前行为与回滚不受影响。
 */
export function isSkillLibraryActive(db: Database.Database): boolean {
  if (readSkillLibraryRootsFromDb(db).length === 0) return false;
  return readSettingsValue(db, SKILL_LIBRARY_MIGRATION_STATE_KEY) === "completed";
}
