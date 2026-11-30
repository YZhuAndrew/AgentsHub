import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DatabaseAdapter, closeDatabase, initDatabase } from "@agentshub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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

/**
 * A pre-skill-library database: the skills table exists in its historical
 * shape, everything else is absent and created by init's IF-NOT-EXISTS
 * schema pass. Each test gets a fresh directory and a fresh initDatabase
 * singleton (closeDatabase resets it), so both tests exercise a real
 * upgrade from a legacy file.
 */
function createLegacyDatabaseFile(dbPath: string): void {
  const legacy = new DatabaseAdapter(dbPath);
  legacy.exec(`
    CREATE TABLE skills (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      content TEXT,
      mcp_config TEXT,
      protocol_type TEXT,
      version TEXT,
      author TEXT,
      tags TEXT,
      is_favorite INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  legacy.run(
    "INSERT INTO skills (id, name, description, content, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)",
    "legacy-1",
    "legacy-skill",
    "old row",
    "old content",
  );
  legacy.close();
}

describe("skill library schema (upgrade from legacy database)", () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-library-upgrade-"));
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("adds library columns, picks table, and index to a legacy database", () => {
    const dbPath = path.join(tmpRoot, "prompthub.db");
    createLegacyDatabaseFile(dbPath);

    const db = initDatabase(dbPath);

    const skillColumns = new Set(
      (
        db.pragma("table_info(skills)") as Array<{ name: string }>
      ).map((column) => column.name),
    );
    for (const column of LIBRARY_COLUMNS) {
      expect(skillColumns.has(column)).toBe(true);
    }

    const picksTable = db.get(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'skill_library_picks'",
    );
    expect(picksTable).toBeDefined();

    const indexRow = db.get(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_skills_library_path'",
    );
    expect(indexRow).toBeDefined();

    // The legacy row survives the upgrade with its data intact.
    const legacyRow = db.get(
      "SELECT id, name, content FROM skills WHERE id = 'legacy-1'",
    ) as { id: string; name: string; content: string } | undefined;
    expect(legacyRow).toEqual({
      id: "legacy-1",
      name: "legacy-skill",
      content: "old content",
    });
  });

  it("records manifest entry 4 and advances user_version", () => {
    const dbPath = path.join(tmpRoot, "prompthub.db");
    createLegacyDatabaseFile(dbPath);

    const db = initDatabase(dbPath);

    const history = db.get(
      "SELECT migration_id, name FROM database_migration_history WHERE migration_id = 4",
    ) as { migration_id: number; name: string } | undefined;
    expect(history?.name).toBe("skill-library-index-v4");

    const userVersion = (
      db.pragma("user_version") as Array<{ user_version: number }>
    )[0]?.user_version;
    expect(userVersion).toBe(4);
  });
});
