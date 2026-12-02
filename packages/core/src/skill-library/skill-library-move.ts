import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";

import {
  skillLibraryRelativePath,
  SkillLibraryPathError,
} from "./skill-library-root";
import { skillGitGate } from "./skill-git-gate";

/**
 * In-app move of a skill (or its whole repo unit) between library roots
 * (DES-SKL-019). Same-volume moves rename; cross-volume moves copy into a
 * hidden staging directory, verify the full file manifest, rename, and only
 * then delete the source — the second and only deletion exception in the
 * runbook. Every row under the unit updates in a single transaction and the
 * affected symlinks are rebound by the caller (DES-SKL-008).
 * 应用内把技能（或其整个仓库单元）在技能库目录间移动（DES-SKL-019）。
 * 同卷直接 rename；跨卷先复制到隐藏暂存目录、按完整清单校验、rename，
 * 校验通过后才删除源——这是手册删除禁令的第二个例外。单元下所有技能行
 * 在单事务内更新，受影响软链由调用方重绑。
 */

export type SkillMoveStatus =
  | "moved"
  | "TARGET_CONFLICT"
  | "COPY_FAILED"
  | "VERIFY_FAILED";

export interface SkillLibraryRootRef {
  id: string;
  path: string;
}

export interface SkillMovePreview {
  unitPath: string;
  targetPath: string;
  affectedSkillIds: string[];
}

export interface SkillMoveResult {
  status: SkillMoveStatus;
  unitPath: string;
  targetPath: string;
  affectedSkillIds: string[];
}

export interface SkillLibraryMoveDeps {
  /** Rename primitive; tests inject EXDEV failures here. */
  rename?: (from: string, to: string) => Promise<void>;
  /** Recursive copy primitive; tests inject copy failures here. */
  copyDir?: (source: string, destination: string) => Promise<void>;
}

const MOVES_DIR = path.join("operations", "skill-library-moves");
/** Files never compared or copied during verification. */
const IGNORED_MOVE_ENTRIES = new Set([".DS_Store"]);

interface ResolvedMoveContext {
  skill: {
    id: string;
    name: string;
    library_path: string | null;
    library_root_id: string | null;
    local_repo_path: string | null;
  };
  unitPath: string;
  unitRootId: string;
  unitRelative: string;
}

function resolveMoveUnit(
  skillDir: string,
): string {
  // The move unit is the nearest directory holding `.git`, else the skill
  // directory itself — collection repos always move as one unit.
  // 移动单元为最近的含 `.git` 目录，否则即技能目录——集合仓库总是整体
  // 移动。
  let current = skillDir;
  for (;;) {
    if (fs.existsSync(path.join(current, ".git"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return skillDir;
    current = parent;
  }
}

function isInsideDirectory(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function assertKnownSkill(
  db: Database.Database,
  skillId: string,
  roots: readonly SkillLibraryRootRef[],
): { skill: Record<string, unknown>; unitPath: string; unitRoot: SkillLibraryRootRef; unitRelative: string } {
  const row = new SkillLibraryDB(db).getLibraryRowById(skillId) as
    | { id: string; name: string; library_path: string; library_root_id: string; local_repo_path: string | null }
    | null;
  if (!row) {
    throw new Error(`skill move requires a library-bound skill, got: ${skillId}`);
  }
  const root = roots.find((candidate) => candidate.id === row.library_root_id);
  if (!root || !row.local_repo_path) {
    throw new Error(
      `skill move could not resolve the library root for skill ${skillId}`,
    );
  }
  const unitPath = resolveMoveUnit(row.local_repo_path);
  const unitRelative = path.relative(path.resolve(root.path), path.resolve(unitPath));
  if (unitRelative.startsWith("..") || path.isAbsolute(unitRelative)) {
    throw new Error(
      `skill move unit for ${skillId} is outside its library root: ${unitPath}`,
    );
  }
  return { skill: row as unknown as Record<string, unknown>, unitPath, unitRoot: root, unitRelative: unitRelative.split(path.sep).join("/") };
}

function listFiles(rootDir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string, prefix: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (IGNORED_MOVE_ENTRIES.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, relative);
      else if (entry.isFile()) {
        files.set(
          relative,
          crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex"),
        );
      }
    }
  };
  walk(rootDir, "");
  return files;
}

function affectedSkillIds(
  db: Database.Database,
  rootId: string,
  unitRelative: string,
): string[] {
  const prefix = `${unitRelative}/`;
  const rows = new SkillLibraryDB(db).listLibraryRows() as Array<{
    id: string;
    library_root_id: string;
    library_path: string | null;
  }>;
  return rows
    .filter(
      (row) =>
        row.library_root_id === rootId &&
        row.library_path &&
        (row.library_path === unitRelative ||
          row.library_path.startsWith(prefix)),
    )
    .map((row) => row.id)
    .sort();
}

async function defaultRename(from: string, to: string): Promise<void> {
  await fs.promises.rename(from, to);
}

async function defaultCopyDir(source: string, destination: string): Promise<void> {
  await fs.promises.cp(source, destination, { recursive: true });
}

function moveJournalDir(opsRoot: string): string {
  return path.join(opsRoot, "skill-library-moves");
}

interface MoveJournal {
  moveId: string;
  skillId: string;
  sourceRootId: string;
  targetRootId: string;
  sourcePath: string;
  targetPath: string;
  stagePath: string;
  phase: "copied" | "renamed";
}

function writeMoveJournal(opsRoot: string, journal: MoveJournal): void {
  fs.mkdirSync(moveJournalDir(opsRoot), { recursive: true });
  fs.writeFileSync(
    path.join(moveJournalDir(opsRoot), `${journal.moveId}.json`),
    JSON.stringify(journal, null, 2),
  );
}

function removeMoveJournal(opsRoot: string, moveId: string): void {
  const dir = moveJournalDir(opsRoot);
  fs.rmSync(path.join(dir, `${moveId}.json`), { force: true });
  // Prune the moves directory when empty so failed attempts leave no
  // operations residue behind.
  // 失败尝试不残留 operations 痕迹：空目录一并清理。
  try {
    fs.rmdirSync(dir);
  } catch {
    // Non-empty: other moves in flight; keep it.
  }
}

function readMoveJournals(opsRoot: string): MoveJournal[] {
  const dir = moveJournalDir(opsRoot);
  if (!fs.existsSync(dir)) return [];
  const journals: MoveJournal[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      journals.push(
        JSON.parse(fs.readFileSync(path.join(dir, entry.name), "utf8")) as MoveJournal,
      );
    } catch {
      // Corrupted move journals are discarded on resume (the source of
      // truth is the filesystem pair source/stage).
      // 损坏的移动日志在续跑时丢弃（事实来源是源/暂存目录对）。
    }
  }
  return journals;
}

function updateRowsForUnit(
  db: Database.Database,
  skillIds: readonly string[],
  targetRootId: string,
  targetRootPath: string,
  oldRootId: string,
  oldUnitRelative: string,
  newUnitRelative: string,
): void {
  const library = new SkillLibraryDB(db);
  const prefix = `${oldUnitRelative}/`;
  const update = db.prepare(
    `UPDATE skills
     SET library_root_id = ?, library_path = ?, repo_path = ?,
         local_repo_path = ?, library_state = 'active'
     WHERE id = ?`,
  );
  db.transaction(() => {
    for (const row of library.listLibraryRows() as Array<{
      id: string;
      library_root_id: string;
      library_path: string | null;
      repo_path: string | null;
      local_repo_path: string | null;
    }>) {
      if (row.library_root_id !== oldRootId || !row.library_path) continue;
      const inUnit =
        row.library_path === oldUnitRelative ||
        row.library_path.startsWith(prefix);
      if (!inUnit) continue;
      const newPath =
        row.library_path === oldUnitRelative
          ? newUnitRelative
          : `${newUnitRelative}${row.library_path.slice(prefix.length - 1)}`;
      const oldAbsolute = row.local_repo_path
        ? row.local_repo_path
        : "";
      const newAbsolute = path.join(
        targetRootPath,
        ...newPath.split("/"),
      );
      const relativeInside = oldAbsolute.startsWith(
        path.join(targetRootPath),
      )
        ? newAbsolute
        : newAbsolute;
      void relativeInside;
      update.run(
        targetRootId,
        newPath,
        newPath.split("/")[0] ?? "",
        newAbsolute,
        row.id,
      );
      void skillIds;
    }
  })();
}

/**
 * Preview the move for confirmation dialogs: unit, destination, and the
 * full list of skills that will move together.
 * 供确认对话框使用的移动预览：单元、目的地与将一起移动的技能清单。
 */
export async function previewSkillMove(input: {
  db: Database.Database;
  skillId: string;
  targetRootId: string;
  roots: readonly SkillLibraryRootRef[];
}): Promise<SkillMovePreview> {
  const { skill, unitPath, unitRoot, unitRelative } = assertKnownSkill(
    input.db,
    input.skillId,
    input.roots,
  );
  void skill;
  const targetRoot = input.roots.find(
    (candidate) => candidate.id === input.targetRootId,
  );
  if (!targetRoot) {
    throw new Error(
      `skill move requires a valid target root id, got: ${input.targetRootId}`,
    );
  }
  const unitName = path.basename(unitPath);
  const parentRelative = path.posix.dirname(unitRelative);
  const targetRelative =
    parentRelative === "." ? unitName : `${parentRelative}/${unitName}`;
  const targetPath = path.join(targetRoot.path, ...targetRelative.split("/"));
  // Containment guard without an existence check: the destination does not
  // exist yet by definition (DES-SKL-019 step 2).
  // 只做越界防护，不要求存在：移动目标定义上尚不存在（DES-SKL-019 步骤 2）。
  skillLibraryRelativePath(targetRoot.path, targetPath);
  return {
    unitPath,
    targetPath,
    affectedSkillIds: affectedSkillIds(
      input.db,
      unitRoot.id,
      unitRelative,
    ),
  };
}

function resolveTargetPath(
  targetRoot: SkillLibraryRootRef,
  unitPath: string,
  unitRelative: string,
): string {
  const parent = path.posix.dirname(unitRelative);
  const unitName = path.basename(unitPath);
  const relative = parent === "." ? unitName : `${parent}/${unitName}`;
  const targetPath = path.join(targetRoot.path, ...relative.split("/"));
  skillLibraryRelativePath(targetRoot.path, targetPath);
  return targetPath;
}

/**
 * Move one skill (or its repo unit) to another library root (DES-SKL-019).
 * 按设计七步把技能（或其仓库单元）移动到另一技能库根（DES-SKL-019）。
 */
export async function moveSkillInLibrary(
  db: Database.Database,
  skillId: string,
  input: { targetRootId: string; opsRoot: string },
  roots: readonly SkillLibraryRootRef[],
  deps: SkillLibraryMoveDeps = {},
): Promise<SkillMoveResult> {
  const targetRoot = roots.find(
    (candidate) => candidate.id === input.targetRootId,
  );
  if (!targetRoot) {
    throw new Error(
      `skill move requires a valid target root id, got: ${input.targetRootId}`,
    );
  }
  const { opsRoot } = input;
  const { unitPath, unitRoot, unitRelative } = assertKnownSkill(db, skillId, roots);
  const targetPath = resolveTargetPath(targetRoot, unitPath, unitRelative);

  // Self/nested targets can never be legal (step 2).
  // 源自身或其子目录之下的目标永远非法（步骤 2）。
  if (
    targetPath === unitPath ||
    isInsideDirectory(unitPath, targetPath)
  ) {
    throw new Error(
      `INVALID_TARGET: skill move target ${targetPath} is inside the moved unit`,
    );
  }
  if (fs.existsSync(targetPath)) {
    return {
      status: "TARGET_CONFLICT",
      unitPath,
      targetPath,
      affectedSkillIds: affectedSkillIds(db, unitRoot.id, unitRelative),
    };
  }

  const skillIds = affectedSkillIds(db, unitRoot.id, unitRelative);
  const rename = deps.rename ?? defaultRename;
  const copyDir = deps.copyDir ?? defaultCopyDir;
  const busy = await (async () => {
    // Steps 4/5: same-volume rename, cross-volume copy+verify+delete.
    try {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      await rename(unitPath, targetPath);
      return { volume: "same" as const };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
      return { volume: "cross" as const, error };
    }
  })();

  const outcome = await (async () => {
    if (busy.volume === "same") return { status: "moved" as const };
    // Cross-volume: journal first, copy to a hidden staging dir, verify the
    // full manifest, rename, then delete the source.
    // 跨卷：先落日志，复制到隐藏暂存目录，校验完整清单，rename 后才删源。
    const moveId = `move-${crypto.randomUUID().slice(0, 8)}`;
    const stagePath = path.join(
      path.dirname(targetPath),
      `.${path.basename(targetPath)}.moving-${crypto.randomUUID().slice(0, 6)}`,
    );
    const journal: MoveJournal = {
      moveId,
      skillId,
      sourceRootId: unitRoot.id,
      targetRootId: targetRoot.id,
      sourcePath: unitPath,
      targetPath,
      stagePath,
      phase: "copied",
    };
    try {
      writeMoveJournal(opsRoot, journal);
      await copyDir(unitPath, stagePath);
      const sourceFiles = listFiles(unitPath);
      const stagedFiles = listFiles(stagePath);
      if (
        sourceFiles.size !== stagedFiles.size ||
        [...sourceFiles].some(
          ([relative, hash]) => stagedFiles.get(relative) !== hash,
        )
      ) {
        fs.rmSync(stagePath, { recursive: true, force: true });
        removeMoveJournal(opsRoot, moveId);
        return { status: "VERIFY_FAILED" as const };
      }
      // The stage directory sits inside the target root by construction:
      // this rename is same-volume and always succeeds, so it uses the raw
      // primitive rather than the injected one.
      // 暂存目录在目标根内，必为同卷 rename，恒成功，用原生实现而非
      // 注入原语。
      await fs.promises.rename(stagePath, targetPath);
      journal.phase = "renamed";
      fs.rmSync(unitPath, { recursive: true, force: true });
      removeMoveJournal(opsRoot, moveId);
      return { status: "moved" as const };
    } catch (error) {
      // Copy failure: source untouched, stage and journal cleaned.
      // 复制失败：源不动，暂存与日志清理。
      fs.rmSync(stagePath, { recursive: true, force: true });
      removeMoveJournal(opsRoot, moveId);
      return { status: "COPY_FAILED" as const, error };
    }
  })();

  if (outcome.status !== "moved") {
    return {
      status: outcome.status,
      unitPath,
      targetPath,
      affectedSkillIds: skillIds,
    };
  }

  updateRowsForUnit(
    db,
    skillIds,
    targetRoot.id,
    targetRoot.path,
    unitRoot.id,
    unitRelative,
    path.relative(path.resolve(targetRoot.path), path.resolve(targetPath)).split(path.sep).join("/"),
  );
  return { status: "moved", unitPath, targetPath, affectedSkillIds: skillIds };
}

/**
 * Startup recovery for interrupted cross-volume moves (DES-SKL-019 step 7):
 * a verified staged copy finishes the move; a bad stage is discarded and
 * the source stays untouched.
 * 启动恢复中断的跨卷移动（DES-SKL-019 第 7 步）：校验通过的暂存副本补完
 * 移动；坏暂存被丢弃，源保持不变。
 */
export async function resumePendingSkillMoves(
  db: Database.Database,
  roots: readonly SkillLibraryRootRef[],
  opsRoot: string,
  deps: SkillLibraryMoveDeps = {},
): Promise<{ completed: number; discarded: number }> {
  let completed = 0;
  let discarded = 0;
  for (const journal of readMoveJournals(opsRoot)) {
    const sourceRoot = roots.find(
      (candidate) => candidate.id === journal.sourceRootId,
    );
    const targetRoot = roots.find(
      (candidate) => candidate.id === journal.targetRootId,
    );
    if (!sourceRoot || !targetRoot) {
      discarded += 1;
      fs.rmSync(path.join(moveJournalDir(opsRoot), `${journal.moveId}.json`), { force: true });
      continue;
    }
    const stageExists = fs.existsSync(journal.stagePath);
    const verified =
      stageExists &&
      (() => {
        try {
          const sourceFiles = listFiles(journal.sourcePath);
          const stagedFiles = listFiles(journal.stagePath);
          if (sourceFiles.size !== stagedFiles.size) return false;
          return ![...sourceFiles].some(
            ([relative, hash]) => stagedFiles.get(relative) !== hash,
          );
        } catch {
          return false;
        }
      })();
    if (verified) {
      // Same verification → finish the move: rename, delete source, rows.
      fs.mkdirSync(path.dirname(journal.targetPath), { recursive: true });
      // Same-volume by construction (stage sits inside the target root).
      // 暂存在目标根内，必为同卷。
      await fs.promises.rename(journal.stagePath, journal.targetPath);
      fs.rmSync(journal.sourcePath, { recursive: true, force: true });
      fs.rmSync(path.join(moveJournalDir(opsRoot), `${journal.moveId}.json`), { force: true });
      const { unitRelative } = (() => {
        const relative = path.relative(
          path.resolve(sourceRoot.path),
          path.resolve(journal.sourcePath),
        );
        return { unitRelative: relative.split(path.sep).join("/") };
      })();
      const newUnitRelative = path
        .relative(path.resolve(targetRoot.path), path.resolve(journal.targetPath))
        .split(path.sep)
        .join("/");
      const affected = affectedSkillIds(db, sourceRoot.id, unitRelative);
      updateRowsForUnit(
        db,
        affected,
        targetRoot.id,
        targetRoot.path,
        sourceRoot.id,
        unitRelative,
        newUnitRelative,
      );
      completed += 1;
    } else {
      // Bad stage: drop it and the journal; the source stays untouched.
      // 坏暂存：丢弃暂存与日志；源保持不变。
      fs.rmSync(journal.stagePath, { recursive: true, force: true });
      fs.rmSync(path.join(moveJournalDir(opsRoot), `${journal.moveId}.json`), { force: true });
      discarded += 1;
    }
  }
  return { completed, discarded };
}

export { SkillLibraryPathError };
