import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { closeDatabase, initDatabase } from "@agentshub/db";
import { afterEach, describe, expect, it } from "vitest";

const LIBRARY_COLUMNS = [
  "library_root_id",
  "library_path",
  "library_state",
  "name_source",
  "repo_kind",
  "repo_path",
  "library_disabled",
  "remote_head_commit",
  "git_status",
  "git_status_checked_at",
] as const;

describe("skill library schema (fresh install)", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-library-schema-"));

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("exposes the skill library columns, picks table, and unique index", () => {
    const db = initDatabase(path.join(tmpRoot, "prompthub.db"));

    const skillColumns = new Set(
      (
        db.pragma("table_info(skills)") as Array<{
          name: string;
        }>
      ).map((column) => column.name),
    );
    for (const column of LIBRARY_COLUMNS) {
      expect(skillColumns.has(column)).toBe(true);
    }

    const picksColumns = (
      db.pragma("table_info(skill_library_picks)") as Array<{
        name: string;
        pk: number;
      }>
    ).map((column) => ({ name: column.name, pk: column.pk }));
    expect(picksColumns.map((column) => column.name).sort()).toEqual([
      "created_at",
      "repo_path",
      "root_id",
      "skill_path",
    ]);
    const primaryKeyParts = picksColumns
      .filter((column) => column.pk > 0)
      .sort((left, right) => left.pk - right.pk)
      .map((column) => column.name);
    expect(primaryKeyParts).toEqual(["root_id", "repo_path", "skill_path"]);

    const indexRow = db.get(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_skills_library_path'",
    ) as { sql: string } | undefined;
    expect(indexRow?.sql).toBeDefined();
    expect(indexRow?.sql).toContain("library_root_id");
    expect(indexRow?.sql).toContain("library_path");
    expect(indexRow?.sql).toContain("WHERE");
  });

  it("enforces the composite uniqueness only for library-bound rows", () => {
    const db = initDatabase(path.join(tmpRoot, "prompthub.db"));
    const insert = db.prepare(`
      INSERT INTO skills (
        id, name, description, content, mcp_config, protocol_type, version,
        author, tags, is_favorite, created_at, updated_at,
        library_root_id, library_path
      ) VALUES (?, ?, '', '', '{}', 'standard', '', '', '[]', 0, 1, 1, ?, ?)
    `);

    insert.run("s1", "alpha", "lib_a", "repo-one/alpha");
    insert.run("s2", "beta", "lib_a", "repo-one/beta");

    // A second row bound to the same root and path must be rejected.
    expect(() => insert.run("s3", "gamma", "lib_a", "repo-one/alpha")).toThrow();

    // Rows that are not library-bound (NULL key) never collide.
    const insertUnbound = db.prepare(`
      INSERT INTO skills (
        id, name, description, content, mcp_config, protocol_type, version,
        author, tags, is_favorite, created_at, updated_at,
        library_root_id, library_path
      ) VALUES (?, ?, '', '', '{}', 'standard', '', '', '[]', 0, 1, 1, NULL, NULL)
    `);
    insertUnbound.run("u1", "legacy-one");
    insertUnbound.run("u2", "legacy-two");
    expect(
      (
        db.get("SELECT COUNT(*) AS count FROM skills") as { count: number }
      ).count,
    ).toBe(4);
  });

  it("rejects a duplicate pick entry and accepts distinct paths", () => {
    const db = initDatabase(path.join(tmpRoot, "prompthub.db"));
    const insertPick = db.prepare(`
      INSERT INTO skill_library_picks (root_id, repo_path, skill_path, created_at)
      VALUES (?, ?, ?, 1)
    `);
    insertPick.run("lib_a", "collection-repo", "collection-repo/deep/skill");
    expect(() =>
      insertPick.run("lib_a", "collection-repo", "collection-repo/deep/skill"),
    ).toThrow();
    insertPick.run("lib_b", "collection-repo", "collection-repo/deep/skill");
  });
});
