import * as path from "node:path";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";
import {
  moveSkillInLibrary,
  previewSkillMove,
  resumePendingSkillMoves,
  type SkillLibraryMoveDeps,
  type SkillLibraryRootRef,
} from "@agentshub/core";
import { getUserDataPath, readSkillLibraryRootsFromDb } from "@agentshub/core";

import { rebindSkillLinks } from "./skill-platform-symlink-reconciliation";
import { getSupportedPlatforms } from "./skill-installer-platform";
import { getPlatformSkillsDir } from "./skill-installer-utils";
import * as fs from "node:fs";
import * as os from "node:os";

export interface SkillLibraryMovePreviewPayload {
  unitPath: string;
  targetPath: string;
  affectedSkillIds: string[];
  affectedSkillNames: string[];
}

export interface SkillLibraryMovePayload {
  status: "moved" | "TARGET_CONFLICT" | "COPY_FAILED" | "VERIFY_FAILED";
  unitPath: string;
  targetPath: string;
  affectedSkillIds: string[];
}

/** Repos with an in-flight move; a second move on them reports BUSY. */
const busyUnits = new Set<string>();

function rootsFromDb(db: Database.Database): SkillLibraryRootRef[] {
  return readSkillLibraryRootsFromDb(db).map((root) => ({
    id: root.id,
    path: root.path,
  }));
}

function opsRootFor(userDataPath: string): string {
  return path.join(userDataPath, "data", "operations");
}

function platformSkillDirs(): string[] {
  const dirs: string[] = [];
  try {
    for (const platform of getSupportedPlatforms()) {
      dirs.push(getPlatformSkillsDir(platform));
    }
  } catch {
    // Platform discovery is advisory.
  }
  dirs.push(path.join(os.homedir(), ".agents", "skills"));
  return dirs;
}

/** Structured move error codes surfaced over IPC. */
export type SkillMoveErrorCode =
  | "INVALID_TARGET"
  | "BUSY"
  | "SKILL_NOT_FOUND"
  | "ROOT_NOT_FOUND"
  | "MOVE_FAILED";

export class SkillMoveError extends Error {
  readonly code: SkillMoveErrorCode;
  constructor(code: SkillMoveErrorCode, message: string) {
    super(message);
    this.name = "SkillMoveError";
    this.code = code;
  }
}

/**
 * Preview the move (unit, destination, affected skills) for the dialog.
 * 为移动弹窗输出单元、目的地与受影响技能。
 */
export async function previewSkillLibraryMove(
  db: Database.Database,
  input: { skillId: string; targetRootId: string },
): Promise<SkillLibraryMovePreviewPayload> {
  const preview = await previewSkillMove({
    db,
    skillId: input.skillId,
    targetRootId: input.targetRootId,
    roots: rootsFromDb(db),
  });
  const rows = new SkillLibraryDB(db).listLibraryRows() as Array<{
    id: string;
    name: string;
  }>;
  const nameById = new Map(rows.map((row) => [row.id, row.name]));
  return {
    ...preview,
    affectedSkillNames: preview.affectedSkillIds.map(
      (id) => nameById.get(id) ?? id,
    ),
  };
}

/**
 * Execute the move, then immediately rebind the affected symlinks so the
 * platforms keep working without waiting for the next startup pass.
 * 执行移动并立即重绑受影响软链，平台无需等下一次启动即可继续工作。
 */
export interface SkillLibraryMoveServiceDeps extends SkillLibraryMoveDeps {
  /** Platform skills directories to rebind; defaults to all platforms. */
  platformSkillDirs?: readonly string[];
  /** Data root for legacy-target adoption; defaults to the user data root. */
  dataRoot?: string;
  managedSkillsRoot?: string;
  canonicalWorkspaceRoot?: string;
}

export async function moveSkillLibraryEntry(
  db: Database.Database,
  input: { skillId: string; targetRootId: string },
  deps: SkillLibraryMoveServiceDeps = {},
): Promise<SkillLibraryMovePayload> {
  const roots = rootsFromDb(db);
  const rows = new SkillLibraryDB(db).listLibraryRows() as Array<{
    id: string;
    name: string;
    local_repo_path: string | null;
  }>;
  const row = rows.find((candidate) => candidate.id === input.skillId);
  if (!row) {
    throw new SkillMoveError("SKILL_NOT_FOUND", `Skill not found: ${input.skillId}`);
  }
  const unitDir = row.local_repo_path
    ? path.dirname(row.local_repo_path) === row.local_repo_path
      ? row.local_repo_path
      : nearestGitRoot(row.local_repo_path)
    : null;
  if (!unitDir) {
    throw new SkillMoveError("SKILL_NOT_FOUND", `No local directory for skill ${input.skillId}`);
  }
  if (busyUnits.has(unitDir)) {
    throw new SkillMoveError("BUSY", `A git operation is in progress for ${unitDir}`);
  }
  busyUnits.add(unitDir);
  try {
    const result = await moveSkillInLibrary(
      db,
      input.skillId,
      {
        targetRootId: input.targetRootId,
        opsRoot: opsRootFor(getUserDataPath()),
      },
      roots,
      deps,
    );
    // Rebind right after the files landed so the platform links point at
    // the new location immediately (DES-SKL-008).
    // 文件落盘后立刻重绑，平台软链马上指向新位置（DES-SKL-008）。
    if (result.status === "moved") {
      const userDataRoot = getUserDataPath();
      const dataRoot = deps.dataRoot ?? userDataRoot;
      const platformDirs =
        deps.platformSkillDirs ?? platformSkillDirs();
      const library = new SkillLibraryDB(db);
      const activeRoots = readSkillLibraryRootsFromDb(db);
      const libraryTargets: Record<string, string> = {};
      for (const entry of library.listLibraryRows() as Array<{
        id: string;
        library_path: string | null;
        library_root_id: string;
      }>) {
        const root = activeRoots.find(
          (candidate) => candidate.id === entry.library_root_id,
        );
        if (!root || !entry.library_path) continue;
        libraryTargets[entry.id] = path.join(
          root.path,
          ...entry.library_path.split("/"),
        );
      }
      await rebindSkillLinks(result.affectedSkillIds, {
        managedSkillsRoot:
          deps.managedSkillsRoot ?? path.join(userDataRoot, "data", "skills"),
        canonicalWorkspaceRoot:
          deps.canonicalWorkspaceRoot ??
          path.join(userDataRoot, "cache", "skill-workspaces"),
        skills: rows.map((entry) => ({ id: entry.id, name: entry.name })),
        platforms: platformDirs.map((skillsDir, index) => ({
          id: `platform-${index}`,
          skillsDir,
        })),
        dataRoot,
        libraryTargets,
        // Moves between library roots must rebind links that point at the
        // OLD root, not just the three legacy families.
        // 库根之间的移动必须重绑指向旧根的软链。
        adoptableRootPaths: roots.map((root) => root.path),
        scanUnrecordedLinks: true,
      });
    }
    return {
      status: result.status,
      unitPath: result.unitPath,
      targetPath: result.targetPath,
      affectedSkillIds: result.affectedSkillIds,
    };
  } finally {
    busyUnits.delete(unitDir);
  }
}

function nearestGitRoot(dir: string): string {
  let current = dir;
  for (;;) {
    try {
      if (fs.existsSync(path.join(current, ".git"))) return current;
    } catch {
      return dir;
    }
    const parent = path.dirname(current);
    if (parent === current) return dir;
    current = parent;
  }
}

/**
 * Startup recovery for interrupted cross-volume moves.
 * 启动时恢复中断的跨卷移动。
 */
export async function resumeSkillLibraryMovesOnStartup(
  db: Database.Database,
  deps: SkillLibraryMoveServiceDeps = {},
): Promise<{ completed: number; discarded: number }> {
  return resumePendingSkillMoves(
    db,
    rootsFromDb(db),
    opsRootFor(getUserDataPath()),
    deps,
  );
}
