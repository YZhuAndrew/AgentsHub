import * as fs from "node:fs";
import * as path from "node:path";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";
import { parseGitRepo } from "@agentshub/shared/utils/git-repo";
import { computeSkillPackageFingerprintV1Sync } from "@agentshub/shared/utils/skill-source-update";

import { encodeCanonicalResourceDirectory } from "../canonical-resource-path";

export const SKILL_LIBRARY_MIGRATION_STATE_KEY = "skillLibraryMigrationState";

const JOURNAL_DIR = path.join("operations", "skill-library-migration");
const JOURNAL_FILE = "journal.json";
const CONFLICT_DIR = ".prompthub-migration";

export interface SkillLibraryMigrationJournal {
  version: 1;
  status: "in-progress" | "completed" | "rolled-back";
  targetRootId: string;
  startedAt: string;
  updatedAt: string;
  skills: Record<
    string,
    {
      targetPath: string;
      status: "pending" | "copied" | "bound" | "conflict";
      conflictPath?: string;
    }
  >;
  /** Platform symlinks captured before the move, for rollback (DES-DST-005). */
  links: Record<string, string>;
}

export interface SkillLibraryMigrationOptions {
  /** Canonical data root holding `skills/<id>/files` bundles. */
  dataRoot: string;
  /** User-picked target skill library root (absolute). */
  targetRoot: string;
  /** Library root id recorded into migrated rows. */
  targetRootId: string;
  /** Operational database (rows updated in place). */
  db: Database.Database;
  /** Progress callback for the wizard. */
  onProgress?: (progress: {
    total: number;
    index: number;
    skillId: string;
  }) => void;
  /**
   * Test hook: throw at a named boundary (`skill:<id>:<phase>`) to exercise
   * the resume path. 测试注入：在指定边界抛错以验证续跑。
   */
  faultAt?: string;
}

export interface SkillLibraryMigrationResult {
  status: "completed" | "resumed-completed";
  migrated: number;
  bound: number;
  conflicted: number;
  total: number;
  conflicts: Array<{ skillId: string; name: string; targetPath: string }>;
}

export function skillLibraryMigrationJournalPath(
  dataRoot: string,
): string {
  return path.join(dataRoot, JOURNAL_DIR, JOURNAL_FILE);
}

/** Read the migration journal; corrupted content throws (fail closed). */
export function readSkillLibraryMigrationJournal(
  dataRoot: string,
): SkillLibraryMigrationJournal | null {
  const journalPath = skillLibraryMigrationJournalPath(dataRoot);
  if (!fs.existsSync(journalPath)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  } catch (error) {
    throw new Error(
      `skill-library migration journal is corrupted: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const journal = parsed as Partial<SkillLibraryMigrationJournal>;
  if (
    !journal ||
    journal.version !== 1 ||
    typeof journal.status !== "string" ||
    typeof journal.skills !== "object" ||
    journal.skills === null
  ) {
    throw new Error("skill-library migration journal is corrupted");
  }
  return journal as SkillLibraryMigrationJournal;
}

function writeJournal(
  dataRoot: string,
  journal: SkillLibraryMigrationJournal,
): void {
  const journalDir = path.join(dataRoot, JOURNAL_DIR);
  fs.mkdirSync(journalDir, { recursive: true });
  journal.updatedAt = new Date().toISOString();
  const journalPath = skillLibraryMigrationJournalPath(dataRoot);
  const tmpPath = `${journalPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(journal, null, 2));
  fs.renameSync(tmpPath, journalPath);
}

function throwFault(faultAt: string | undefined, boundary: string): void {
  if (faultAt === boundary) {
    throw new Error(`injected migration fault at ${boundary}`);
  }
}

interface BundleRow {
  id: string;
  name: string;
  source_url: string | null;
  source_directory: string | null;
}

function listBundleRows(dataRoot: string, db: Database.Database): BundleRow[] {
  const bundlesDir = path.join(dataRoot, "skills");
  if (!fs.existsSync(bundlesDir)) return [];
  const rows: BundleRow[] = [];
  const statement = db.prepare(
    `SELECT id, name, source_url, source_directory
     FROM skills WHERE id = ?`,
  );
  for (const entry of fs.readdirSync(bundlesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!fs.existsSync(path.join(bundlesDir, entry.name, "files"))) continue;
    const row = statement.get(entry.name) as BundleRow | undefined;
    if (row) rows.push(row);
  }
  // Deterministic order: id ascending drives the "first wins" repo naming.
  // 确定性顺序：按 id 升序驱动仓库命名的先到先得。
  return rows.sort((left, right) => (left.id < right.id ? -1 : 1));
}

function repoFromSourceUrl(
  sourceUrl: string | null,
): { owner: string; repo: string } | null {
  if (!sourceUrl) return null;
  const parsed = parseGitRepo(sourceUrl);
  if (!parsed) return null;
  const withoutProtocol = parsed.repositoryUrl
    .replace(/^https?:\/\//, "")
    .replace(/^git@/, "");
  const segments = withoutProtocol.split("/").filter(Boolean);
  if (segments.length < 2) return null;
  return { owner: segments.at(-2)!, repo: segments.at(-1)! };
}

interface TargetPlan {
  repoName: string;
  skillSubPath: string;
  libraryPath: string;
  repoPath: string;
}

/**
 * Derive `<repoName>/<sourceDirectory>` per DES-DST-003. When a later skill
 * shares the repo name but comes from a different owner, the repo is renamed
 * `<owner>--<repo>` (first come, first served in id order).
 * 按 DES-DST-003 推导目标路径。后续技能同仓库不同 owner 时改用
 * `<owner>--<repo>`（按 id 顺序先到先得）。
 */
function planTarget(
  row: BundleRow,
  claimedRepos: Map<string, string>,
): TargetPlan {
  const source = repoFromSourceUrl(row.source_url);
  let repoName: string;
  if (source) {
    const claimedBy = claimedRepos.get(source.repo);
    if (claimedBy === undefined || claimedBy === source.owner) {
      repoName = source.repo;
    } else {
      repoName = `${source.owner}--${source.repo}`;
    }
    claimedRepos.set(source.repo, claimedBy ?? source.owner);
    if (repoName !== source.repo) {
      claimedRepos.set(repoName, source.owner);
    }
  } else {
    repoName = row.name;
  }
  const skillSubPath = (row.source_directory ?? "")
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    .join("/");
  const repoPath = repoName;
  return {
    repoName,
    skillSubPath,
    libraryPath: skillSubPath
      ? `${repoName}/${skillSubPath}`
      : repoName,
    repoPath,
  };
}

function directoryFingerprint(directory: string): string {
  const files: Array<{ path: string; content: string }> = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, relative);
      } else if (entry.isFile()) {
        files.push({ path: relative, content: fs.readFileSync(full, "utf8") });
      }
    }
  };
  if (!fs.existsSync(directory)) return "";
  walk(directory, "");
  files.sort((left, right) => (left.path < right.path ? -1 : 1));
  return computeSkillPackageFingerprintV1Sync(files).fingerprint;
}

function uniqueConflictPath(
  targetRoot: string,
  row: BundleRow,
): string {
  const base = `${row.name}-${row.id.slice(0, 8)}`;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate =
      attempt === 0
        ? path.posix.join(CONFLICT_DIR, base, path.basename(row.name) || "skill")
        : path.posix.join(
            CONFLICT_DIR,
            `${base}-${attempt}`,
            path.basename(row.name) || "skill",
          );
    if (!fs.existsSync(path.join(targetRoot, candidate))) return candidate;
  }
  return path.posix.join(CONFLICT_DIR, base, row.id);
}

function copyBundleIntoPlace(
  bundleFilesDir: string,
  absoluteTarget: string,
): void {
  const parent = path.dirname(absoluteTarget);
  fs.mkdirSync(parent, { recursive: true });
  const tmpDir = path.join(
    parent,
    `.tmp-migration-${path.basename(absoluteTarget)}`,
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.cpSync(bundleFilesDir, tmpDir, { recursive: true });
  try {
    fs.renameSync(tmpDir, absoluteTarget);
  } catch (error) {
    // A directory appeared at the target between the existence check and
    // the rename: keep the existing folder untouched, drop the staged copy,
    // and let the caller treat this as a conflict lane input.
    // 存在检查与 rename 之间目标冒出了目录：保留已有目录、丢弃暂存，
    // 由调用方按冲突通道处理。
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (
      (error as NodeJS.ErrnoException).code === "ENOTEMPTY" ||
      (error as NodeJS.ErrnoException).code === "EEXIST" ||
      (error as NodeJS.ErrnoException).code === "EISDIR"
    ) {
      throw new TargetAppearedError(absoluteTarget);
    }
    throw error;
  }
}

/** The target directory appeared mid-flight; route to the conflict lane. */
export class TargetAppearedError extends Error {
  readonly targetPath: string;
  constructor(targetPath: string) {
    super(
      `skill migration target appeared mid-flight: ${targetPath}`,
    );
    this.name = "TargetAppearedError";
    this.targetPath = targetPath;
  }
}

/**
 * One-time migration from `data/skills` bundles into the user-owned library
 * root (DES-DST-003). The journal entry is durably written before each
 * side effect, so an interrupted run resumes to the same end state; bundles
 * under `data/skills` are never modified.
 * 从 data/skills bundle 到用户技能库的一次性迁移（DES-DST-003）。每个副作用
 * 前先落日志，中断后可续跑至同一终态；data/skills 下的 bundle 全程不变。
 */
export async function runSkillLibraryMigration(
  options: SkillLibraryMigrationOptions,
): Promise<SkillLibraryMigrationResult> {
  const { dataRoot, targetRoot, targetRootId, db, faultAt } = options;
  const existing = readSkillLibraryMigrationJournal(dataRoot);
  const journal: SkillLibraryMigrationJournal =
    existing?.status === "in-progress"
      ? existing
      : {
          version: 1,
          status: "in-progress",
          targetRootId,
          startedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          skills: {},
          links: {},
        };

  const rows = listBundleRows(dataRoot, db);
  const claimedRepos = new Map<string, string>();
  const plans = new Map<string, TargetPlan>();
  for (const row of rows) {
    if (journal.skills[row.id]?.status === "copied") {
      // Resumed run: keep the committed target from the journal.
      // 续跑：沿用日志中已提交的目标。
      plans.set(row.id, {
        repoName: row.source_directory ?? "",
        skillSubPath: "",
        libraryPath: journal.skills[row.id].targetPath,
        repoPath: journal.skills[row.id].targetPath.split("/")[0] ?? "",
      });
      continue;
    }
    const plan = planTarget(row, claimedRepos);
    plans.set(row.id, plan);
    journal.skills[row.id] = {
      targetPath: plan.libraryPath,
      status: "pending",
    };
  }
  writeJournal(dataRoot, journal);

  const library = new SkillLibraryDB(db);
  let migrated = 0;
  let bound = 0;
  let conflicted = 0;
  const conflicts: SkillLibraryMigrationResult["conflicts"] = [];
  // Occupancy is scoped to the target root: identical relative paths under
  // other roots do not collide (DES-DST-003 composite uniqueness).
  // 占用按目标根维度：其他根下的相同相对路径不构成碰撞。
  const occupiedPaths = new Set<string>(
    (
      library.listLibraryRows() as Array<{
        library_path: string;
        library_root_id: string;
      }>
    )
      .filter((row) => row.library_root_id === targetRootId)
      .map((row) => row.library_path)
      .filter(Boolean),
  );

  for (const [index, row] of rows.entries()) {
    options.onProgress?.({ total: rows.length, index, skillId: row.id });
    const entry = journal.skills[row.id];
    if (entry && entry.status !== "pending") {
      if (entry.status === "bound") bound += 1;
      else if (entry.status === "conflict") conflicted += 1;
      else migrated += 1;
      continue;
    }
    const plan = plans.get(row.id)!;
    const bundleFilesDir = path.join(dataRoot, "skills", row.id, "files");
    let finalLibraryPath = plan.libraryPath;
    let status: SkillLibraryMigrationJournal["skills"][string]["status"] =
      "copied";
    let conflictPath: string | undefined;

    const bundleFingerprint = directoryFingerprint(bundleFilesDir);
    const absoluteTarget = path.join(targetRoot, finalLibraryPath);
    // Any existing directory at the target enters the bind-or-conflict
    // lanes — real library folders without a root SKILL.md (collection
    // repos) must never be renamed over (ENOTEMPTY at best, data loss at
    // worst). 目标已存在目录一律走绑定或冲突通道：真实库目录可能没有
    // 根 SKILL.md（集合仓库），绝不允许 rename 覆盖。
    const targetExists = fs.existsSync(absoluteTarget);
    const pathOccupied = occupiedPaths.has(finalLibraryPath);
    if (targetExists) {
      const targetFingerprint = directoryFingerprint(absoluteTarget);
      if (targetFingerprint === bundleFingerprint && !pathOccupied) {
        status = "bound";
        bound += 1;
      } else {
        finalLibraryPath = uniqueConflictPath(targetRoot, row);
        conflictPath = finalLibraryPath;
        status = "conflict";
        conflicted += 1;
        conflicts.push({
          skillId: row.id,
          name: row.name,
          targetPath: finalLibraryPath,
        });
      }
    }
    throwFault(faultAt, `skill:${row.id}:target-plan`);
    if (status !== "bound") {
      // Copied and conflicted lanes both materialize the bundle; only the
      // bound lane reuses an identical directory as-is.
      // 复制与冲突通道都要落盘内容；只有绑定通道原样复用相同目录。
      writeJournal(dataRoot, journal);
      copyBundleIntoPlace(bundleFilesDir, path.join(targetRoot, finalLibraryPath));
      throwFault(faultAt, `skill:${row.id}:copy`);
      if (status === "copied") migrated += 1;
    }
    journal.skills[row.id] = {
      targetPath: finalLibraryPath,
      status,
      ...(conflictPath ? { conflictPath } : {}),
    };
    occupiedPaths.add(finalLibraryPath);

    throwFault(faultAt, `skill:${row.id}:row-update`);
    library.updateLibraryDerivedColumns(row.id, {
      library_root_id: targetRootId,
      library_path: finalLibraryPath,
      repo_path: status === "conflict" ? finalLibraryPath.split("/")[0] ?? "" : plan.repoPath,
      repo_kind: "plain",
      local_repo_path: path.join(targetRoot, finalLibraryPath),
      library_state: status === "conflict" ? "migration-conflict" : "active",
    });
    writeJournal(dataRoot, journal);
  }

  // The library flips on only after every bundle reached its final state.
  // 只有全部 bundle 到达终态后才翻转库启用状态。
  throwFault(faultAt, "finalize");
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    SKILL_LIBRARY_MIGRATION_STATE_KEY,
    JSON.stringify("completed"),
  );
  journal.status = "completed";
  writeJournal(dataRoot, journal);

  return {
    status: existing?.status === "in-progress" ? "resumed-completed" : "completed",
    migrated,
    bound,
    conflicted,
    total: rows.length,
    conflicts,
  };
}

/** Encode a bundle id the way the canonical filesystem spells it. */
export function migrationBundleDirectory(id: string): string {
  return encodeCanonicalResourceDirectory(id);
}
