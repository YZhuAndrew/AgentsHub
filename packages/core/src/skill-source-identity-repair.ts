import type { DatabaseAdapter } from "@agentshub/db";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";

export interface SkillSourceIdentityRepairResult {
  scanned: number;
  repaired: number;
}

type RepairRow = {
  id: string;
  source_url: string | null;
  source_id: string | null;
  source_branch: string | null;
  source_directory: string | null;
  canonical_skill_path: string | null;
};

function isHttpUrl(value: string): boolean {
  return value.startsWith("http://") || value.startsWith("https://");
}

function isLegacyRepoLevelIdentity(row: RepairRow): boolean {
  if (!row.source_url || !row.source_id || !isHttpUrl(row.source_url)) {
    return false;
  }
  // Only the undiscriminated shape is poison: any branch, directory, or
  // canonical path makes the derived identity per-skill exact.
  if (row.source_branch || row.source_directory || row.canonical_skill_path) {
    return false;
  }
  return (
    row.source_id ===
    buildSkillSourceId({
      sourceType: "installed-source",
      sourceUrl: row.source_url,
    })
  );
}

/**
 * Null `skills.source_id` rows stamped with the legacy repo-level
 * `installed-source` identity of their own http(s) `source_url`.
 *
 * Multi-skill repositories share one root URL, so every sibling derived the
 * same value and the first refreshed row claimed the unique column, making
 * all other siblings permanently un-updatable ("Skill source already
 * exists"). Nulled identities are safe: they are recomputable on demand, and
 * source matching falls back to `content_url` / `source_url`. Exact
 * local-directory identities and authoritative catalog ids never match the
 * predicate, so idempotence needs no marker file.
 */
export function repairSkillSourceIdentities(
  database: DatabaseAdapter.Database,
): SkillSourceIdentityRepairResult {
  const rows = database
    .prepare(
      `SELECT id, source_url, source_id, source_branch, source_directory, canonical_skill_path
       FROM skills
       WHERE source_id IS NOT NULL AND source_id <> ''
         AND (source_url LIKE 'http://%' OR source_url LIKE 'https://%')`,
    )
    .all() as RepairRow[];

  const poisonedIds = rows.filter(isLegacyRepoLevelIdentity).map((row) => row.id);
  if (poisonedIds.length === 0) {
    return { scanned: rows.length, repaired: 0 };
  }

  const update = database.prepare(
    "UPDATE skills SET source_id = NULL WHERE id = ?",
  );
  const transaction = database.transaction(() => {
    for (const id of poisonedIds) {
      update.run(id);
    }
  });
  transaction();

  return { scanned: rows.length, repaired: poisonedIds.length };
}
