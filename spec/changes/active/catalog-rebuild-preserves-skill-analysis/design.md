# Design: catalog-rebuild-preserves-skill-analysis

## Boundary statement

- Canonical files under `data/skills/<id>/` remain the sole authority for skill
  content and metadata (unchanged).
- Skill AI category-analysis fields remain DB-only derived metadata; analysis
  writes still never republish canonical files (`updateAnalysisFields` design,
  unchanged).
- New rule: `stageCanonicalStorageDatabase` must treat the four `ai_*` columns
  as operational state to carry forward from the operational source database,
  joined by skill id — the same spirit as `LOCAL_DATABASE_AUTHORITY_TABLES`
  table preservation, but at column granularity because the `skills` table
  itself is projected from files.

## Change

`packages/core/src/canonical-storage-shadow.ts`:

- New private helper `preserveSkillAnalysisFields(database, sourcePath)`:
  read the four analysis columns from the operational source (read-only) for
  rows where any is non-null, then `UPDATE skills SET ... WHERE id = ?` on the
  staged database inside one transaction; returns the number of rows updated.
- Call it in `stageCanonicalStorageDatabase` after the skill projection
  transaction, only when `options.operationalSourceDatabasePath` is set.
- Extend `StageCanonicalStorageDatabaseResult` with
  `preservedSkillAnalysisFields: number`.

Callers affected (all benefit, none need edits): catalog reconcile
(`canonical-storage-self-heal.ts`), initial publication projector, checkpoint
staging.

## Tradeoffs

- Column-level carry-forward instead of adding `skills` to the preserved-table
  list: the skills table must keep being projected from files (files are the
  authority); wholesale table copy would resurrect deleted/renamed skills.
- Analysis rows whose skill no longer exists are dropped, matching the
  projection (no orphans).
- When the live database is unreadable (corruption), preservation is skipped —
  nothing readable to preserve; self-heal then rebuilds from files as today.

## Verification

- Core unit test in `packages/core/tests/canonical-storage-shadow.test.ts`:
  extend the operational-source rebuild test with analysis rows for a
  surviving skill and a phantom skill; assert carry-forward, drop, and the
  result counter; assert no-source staging leaves analysis empty.
- Desktop integration: `canonical-storage-self-heal.test.ts` end-to-end
  reconcile replaces a database containing analysis fields and they survive.
- Full desktop unit suite plus core test run must stay green.
