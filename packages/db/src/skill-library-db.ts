import Database from "./adapter";

/**
 * Index-row projection of the `skills` table for the user-owned skill
 * library. The library treats SQLite as a rebuildable index: these helpers
 * only touch library-owned columns and never mutate user columns (tags,
 * favorites, AI analysis, safety fields).
 * 技能库的索引投影辅助。SQLite 对技能库只是可重建索引：这些方法只写库方
 * 拥有的派生列，绝不触碰用户列（标签、收藏、AI 分析、安全字段）。
 */
export interface SkillLibraryIndexRow {
  id: string;
  name: string;
  version: string | null;
  description: string | null;
  content: string | null;
  name_source: string | null;
  repo_kind: string | null;
  repo_path: string | null;
  source_url: string | null;
  source_branch: string | null;
  library_root_id: string;
  library_path: string;
  library_state: string | null;
  library_disabled: number;
  tags: string | null;
  is_favorite: number;
  ai_categories: string | null;
  local_repo_path: string | null;
  updated_at: number;
}

export interface SkillLibraryUserColumnPatch {
  tags?: string;
  is_favorite?: number;
  ai_categories?: string;
  library_disabled?: number;
}

export interface SkillLibraryDerivedColumnPatch {
  name?: string;
  version?: string | null;
  description?: string | null;
  content?: string | null;
  name_source?: string | null;
  repo_kind?: string | null;
  repo_path?: string | null;
  source_url?: string | null;
  source_branch?: string | null;
  library_state?: string;
  local_repo_path?: string | null;
  library_root_id?: string;
  library_path?: string;
}

export interface SkillLibraryInsertRow {
  id: string;
  name: string;
  version?: string | null;
  description?: string | null;
  content?: string | null;
  name_source?: string | null;
  repo_kind?: string | null;
  repo_path?: string | null;
  source_url?: string | null;
  source_branch?: string | null;
  library_root_id?: string | null;
  library_path?: string | null;
  library_state?: string | null;
  local_repo_path?: string | null;
}

export interface SkillLibraryNameConflictGroup {
  name: string;
  skillIds: string[];
}

const INDEX_ROW_COLUMNS = `
  id, name, version, description, content, name_source, repo_kind, repo_path,
  source_url, source_branch, library_root_id, library_path, library_state,
  library_disabled, tags, is_favorite, ai_categories, local_repo_path,
  updated_at
` as const;

export class SkillLibraryDB {
  constructor(protected db: Database.Database) {}

  getLibraryRowByLocation(
    rootId: string,
    libraryPath: string,
  ): SkillLibraryIndexRow | null {
    const row = this.db
      .prepare(
        `SELECT ${INDEX_ROW_COLUMNS} FROM skills
         WHERE library_root_id = ? AND library_path = ?`,
      )
      .get(rootId, libraryPath) as SkillLibraryIndexRow | undefined;
    return row ?? null;
  }

  getLibraryRowById(id: string): SkillLibraryIndexRow | null {
    const row = this.db
      .prepare(
        `SELECT ${INDEX_ROW_COLUMNS} FROM skills
         WHERE id = ? AND library_root_id IS NOT NULL AND library_path IS NOT NULL`,
      )
      .get(id) as SkillLibraryIndexRow | undefined;
    return row ?? null;
  }

  listLibraryRows(): SkillLibraryIndexRow[] {
    return this.db
      .prepare(
        `SELECT ${INDEX_ROW_COLUMNS} FROM skills
         WHERE library_root_id IS NOT NULL AND library_path IS NOT NULL`,
      )
      .all() as SkillLibraryIndexRow[];
  }

  listMissingLibraryRowsByName(name: string): SkillLibraryIndexRow[] {
    return this.db
      .prepare(
        `SELECT ${INDEX_ROW_COLUMNS} FROM skills
         WHERE name = ? AND library_state = 'missing'
           AND library_root_id IS NOT NULL AND library_path IS NOT NULL`,
      )
      .all(name) as SkillLibraryIndexRow[];
  }

  insertLibraryRow(row: SkillLibraryInsertRow): void {
    const now = Date.now();
    this.db.run(
      `INSERT INTO skills (
         id, name, description, content, protocol_type, version, author, tags,
         name_source, repo_kind, repo_path, source_url, source_branch,
         library_root_id, library_path, library_state, local_repo_path,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'standard', ?, '', '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.id,
      row.name,
      row.description ?? null,
      row.content ?? null,
      row.version ?? null,
      row.name_source ?? null,
      row.repo_kind ?? null,
      row.repo_path ?? null,
      row.source_url ?? null,
      row.source_branch ?? null,
      row.library_root_id ?? null,
      row.library_path ?? null,
      row.library_state ?? null,
      row.local_repo_path ?? null,
      now,
      now,
    );
  }

  updateUserColumns(id: string, patch: SkillLibraryUserColumnPatch): void {
    const assignments: string[] = [];
    const values: unknown[] = [];
    if (patch.tags !== undefined) {
      assignments.push("tags = ?");
      values.push(patch.tags);
    }
    if (patch.is_favorite !== undefined) {
      assignments.push("is_favorite = ?");
      values.push(patch.is_favorite);
    }
    if (patch.ai_categories !== undefined) {
      assignments.push("ai_categories = ?");
      values.push(patch.ai_categories);
    }
    if (patch.library_disabled !== undefined) {
      assignments.push("library_disabled = ?");
      values.push(patch.library_disabled);
    }
    if (assignments.length === 0) return;
    this.db.run(
      `UPDATE skills SET ${assignments.join(", ")} WHERE id = ?`,
      ...values,
      id,
    );
  }

  updateLibraryDerivedColumns(
    id: string,
    patch: SkillLibraryDerivedColumnPatch,
    options?: { touchUpdatedAt?: boolean },
  ): void {
    const assignments: string[] = [];
    const values: unknown[] = [];
    const set = (column: string, value: unknown): void => {
      assignments.push(`${column} = ?`);
      values.push(value);
    };
    if (patch.name !== undefined) set("name", patch.name);
    if (patch.version !== undefined) set("version", patch.version);
    if (patch.description !== undefined) set("description", patch.description);
    if (patch.content !== undefined) set("content", patch.content);
    if (patch.name_source !== undefined) set("name_source", patch.name_source);
    if (patch.repo_kind !== undefined) set("repo_kind", patch.repo_kind);
    if (patch.repo_path !== undefined) set("repo_path", patch.repo_path);
    if (patch.source_url !== undefined) set("source_url", patch.source_url);
    if (patch.source_branch !== undefined) {
      set("source_branch", patch.source_branch);
    }
    if (patch.library_state !== undefined) {
      set("library_state", patch.library_state);
    }
    if (patch.local_repo_path !== undefined) {
      set("local_repo_path", patch.local_repo_path);
    }
    if (patch.library_root_id !== undefined) {
      set("library_root_id", patch.library_root_id);
    }
    if (patch.library_path !== undefined) set("library_path", patch.library_path);
    if (assignments.length === 0) return;
    if (options?.touchUpdatedAt) {
      assignments.push("updated_at = ?");
      values.push(Date.now());
    }
    this.db.run(
      `UPDATE skills SET ${assignments.join(", ")} WHERE id = ?`,
      ...values,
      id,
    );
  }

  markLibraryRowsMissing(ids: readonly string[]): void {
    if (ids.length === 0) return;
    const statement = this.db.prepare(
      "UPDATE skills SET library_state = 'missing' WHERE id = ?",
    );
    for (const id of ids) statement.run(id);
  }

  /**
   * Persist the last git read/fetch/ff result for list badges. Writes only
   * the library-owned status columns; never touches user columns.
   * 持久化最近一次 git 读状态/fetch/ff 的结果供列表徽标使用。只写库方
   * 拥有的状态列；绝不触碰用户列。
   */
  updateGitStatus(
    id: string,
    gitStatus: string | null,
    checkedAt: number | null,
    remoteHeadCommit?: string | null,
  ): void {
    this.db.run(
      "UPDATE skills SET git_status = ?, git_status_checked_at = ?, remote_head_commit = ? WHERE id = ?",
      gitStatus,
      checkedAt,
      remoteHeadCommit ?? null,
      id,
    );
  }

  markLibraryRowsUnavailableByRoot(rootId: string): void {
    this.db.run(
      `UPDATE skills SET library_state = 'unavailable'
       WHERE library_root_id = ? AND library_state = 'active'`,
      rootId,
    );
  }

  listLibraryPicks(
    rootId?: string,
  ): Array<{ root_id: string; repo_path: string; skill_path: string }> {
    if (rootId) {
      return this.db
        .prepare(
          "SELECT root_id, repo_path, skill_path FROM skill_library_picks WHERE root_id = ?",
        )
        .all(rootId) as Array<{
        root_id: string;
        repo_path: string;
        skill_path: string;
      }>;
    }
    return this.db
      .prepare("SELECT root_id, repo_path, skill_path FROM skill_library_picks")
      .all() as Array<{ root_id: string; repo_path: string; skill_path: string }>;
  }

  insertLibraryPick(rootId: string, repoPath: string, skillPath: string): void {
    this.db.run(
      "INSERT OR IGNORE INTO skill_library_picks (root_id, repo_path, skill_path, created_at) VALUES (?, ?, ?, ?)",
      rootId,
      repoPath,
      skillPath,
      Date.now(),
    );
  }

  /** Wipe every library-bound index row; legacy unbound rows are untouched. */
  wipeLibraryIndexRows(): void {
    this.db.run(
      "DELETE FROM skills WHERE library_root_id IS NOT NULL AND library_path IS NOT NULL",
    );
  }

  getNameConflictGroups(): SkillLibraryNameConflictGroup[] {
    const rows = this.db
      .prepare(
        `SELECT id, name FROM skills
         WHERE library_state = 'active' AND library_disabled = 0
         ORDER BY name, id`,
      )
      .all() as Array<{ id: string; name: string }>;
    const counts = new Map<string, number>();
    for (const row of rows) {
      counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
    }
    const groups = new Map<string, string[]>();
    for (const row of rows) {
      if ((counts.get(row.name) ?? 0) < 2) continue;
      const bucket = groups.get(row.name);
      if (bucket) bucket.push(row.id);
      else groups.set(row.name, [row.id]);
    }
    return [...groups.entries()].map(([name, skillIds]) => ({
      name,
      skillIds,
    }));
  }
}
