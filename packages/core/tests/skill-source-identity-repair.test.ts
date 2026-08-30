import { DatabaseAdapter, SCHEMA } from "@agentshub/db";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { repairSkillSourceIdentities } from "../src/skill-source-identity-repair";

/**
 * FR-SRC-002 (skill-source-identity-contract): rows stamped with the legacy
 * repo-level `installed-source` identity must be repaired at startup, while
 * authoritative catalog ids and exact local-directory identities survive.
 *
 * Field defect (2026-08-30, dbs-action): ~30 skills bulk-imported from one
 * repository root shared a single derived `installed-source|<repo-url>`
 * identity; the first refreshed sibling claimed the unique column and every
 * other sibling failed updates with "Skill source already exists".
 */

const REPO_URL = "https://github.com/dontbesilent2025/dbskill";
const REPO_LEVEL_ID = buildSkillSourceId({
  sourceType: "installed-source",
  sourceUrl: REPO_URL,
});

type RepairRow = {
  id: string;
  name: string;
  source_url?: string | null;
  source_id?: string | null;
  source_branch?: string | null;
  source_directory?: string | null;
  canonical_skill_path?: string | null;
};

function insertRow(database: DatabaseAdapter.Database, row: RepairRow): void {
  database
    .prepare(
      `INSERT INTO skills (id, name, source_url, source_id, source_branch, source_directory, canonical_skill_path, created_at, updated_at)
       VALUES (@id, @name, @source_url, @source_id, @source_branch, @source_directory, @canonical_skill_path, @created_at, @updated_at)`,
    )
    .run({
      "@id": row.id,
      "@name": row.name,
      "@source_url": row.source_url ?? null,
      "@source_id": row.source_id ?? null,
      "@source_branch": row.source_branch ?? null,
      "@source_directory": row.source_directory ?? null,
      "@canonical_skill_path": row.canonical_skill_path ?? null,
      "@created_at": 0,
      "@updated_at": 0,
    });
}

function getSourceId(
  database: DatabaseAdapter.Database,
  id: string,
): string | null {
  const row = database.prepare("SELECT source_id FROM skills WHERE id = ?").get(
    id,
  ) as { source_id: string | null } | undefined;
  return row?.source_id ?? null;
}

describe("repairSkillSourceIdentities", () => {
  let database: DatabaseAdapter.Database;

  beforeEach(() => {
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
  });

  afterEach(() => {
    database.close();
  });

  it("nulls the legacy repo-level identity of a stamped sibling", () => {
    insertRow(database, {
      id: "poisoned",
      name: "dbs-xhs-title",
      source_url: REPO_URL,
      source_id: REPO_LEVEL_ID,
    });
    insertRow(database, {
      id: "sibling",
      name: "dbs-action",
      source_url: REPO_URL,
      source_id: null,
    });

    const result = repairSkillSourceIdentities(database);

    expect(result.repaired).toBe(1);
    expect(getSourceId(database, "poisoned")).toBeNull();
    expect(getSourceId(database, "sibling")).toBeNull();
  });

  it("keeps authoritative catalog identities", () => {
    insertRow(database, {
      id: "catalog",
      name: "clawhub-skill",
      source_url: REPO_URL,
      source_id: "clawhub-catalog-entry-id",
    });

    const result = repairSkillSourceIdentities(database);

    expect(result.repaired).toBe(0);
    expect(getSourceId(database, "catalog")).toBe("clawhub-catalog-entry-id");
  });

  it("keeps exact local-directory identities from scan imports", () => {
    const localPath = "/Users/demo/.claude/skills/claude-writer";
    insertRow(database, {
      id: "scanned",
      name: "claude-writer",
      source_url: localPath,
      source_id: buildSkillSourceId({
        sourceType: "installed-source",
        sourceUrl: localPath,
      }),
    });

    const result = repairSkillSourceIdentities(database);

    expect(result.repaired).toBe(0);
    expect(getSourceId(database, "scanned")).toBe(
      buildSkillSourceId({
        sourceType: "installed-source",
        sourceUrl: localPath,
      }),
    );
  });

  it("keeps repo-level ids on rows that carry a discriminating field", () => {
    insertRow(database, {
      id: "with-directory",
      name: "dbs-with-dir",
      source_url: REPO_URL,
      source_id: REPO_LEVEL_ID,
      source_directory: "skills/dbs-with-dir",
    });

    const result = repairSkillSourceIdentities(database);

    expect(result.repaired).toBe(0);
    expect(getSourceId(database, "with-directory")).toBe(REPO_LEVEL_ID);
  });

  it("is idempotent and reports the scanned row count", () => {
    insertRow(database, {
      id: "poisoned",
      name: "dbs-xhs-title",
      source_url: REPO_URL,
      source_id: REPO_LEVEL_ID,
    });
    insertRow(database, {
      id: "catalog",
      name: "clawhub-skill",
      source_url: REPO_URL,
      source_id: "clawhub-catalog-entry-id",
    });

    const first = repairSkillSourceIdentities(database);
    expect(first).toEqual({ scanned: 2, repaired: 1 });

    const second = repairSkillSourceIdentities(database);
    expect(second).toEqual({ scanned: 1, repaired: 0 });
    expect(getSourceId(database, "poisoned")).toBeNull();
  });

  it("handles unicode repository URLs without corrupting rows", () => {
    const unicodeUrl = "https://github.com/用户/技能库";
    const unicodeId = buildSkillSourceId({
      sourceType: "installed-source",
      sourceUrl: unicodeUrl,
    });
    insertRow(database, {
      id: "unicode-poisoned",
      name: "unicode-skill",
      source_url: unicodeUrl,
      source_id: unicodeId,
    });

    const result = repairSkillSourceIdentities(database);

    expect(result.repaired).toBe(1);
    expect(getSourceId(database, "unicode-poisoned")).toBeNull();
  });
});
