# Implementation: catalog-rebuild-preserves-skill-analysis

## What shipped

- `packages/core/src/canonical-storage-shadow.ts`
  - New `preserveSkillAnalysisFields()`: carries the four skill AI
    category-analysis columns (`ai_categories`, `ai_analysis_summary`,
    `ai_analyzed_at`, `ai_analysis_content_hash`) from the operational source
    database into the staged database, joined by skill id, in one transaction.
    Rows whose id no longer exists in the projection are dropped.
  - `stageCanonicalStorageDatabase()` calls it after skill projection and
    reports `preservedSkillAnalysisFields` in its result.
- Tests:
  - `packages/core/tests/canonical-storage-shadow.test.ts`: operational-source
    rebuild keeps analysis for a surviving skill, drops a phantom id, and
    reports the preservation count.
  - `apps/desktop/tests/unit/main/canonical-storage-self-heal.test.ts`:
    end-to-end — analysis written between two catalog rebuilds survives the
    second rebuild (the exact user-facing failure sequence).

## Root cause record

`startup:canonical_storage_authority status=catalog-rebuilt` replaces the live
SQLite database with a staged database projected from canonical files. Skills
are projected from bundle documents that never contain analysis fields (by
design, analysis never republishes files), so every rebuild wiped the skill
index. The startup log shows 20 `catalog-rebuilt` events from 2026-08-28 to
2026-09-04, each matching a user-visible index loss (9/1, 9/2, 9/3, 9/4).

## Boundary decision

Canonical files stay the authority for skill content/metadata; analysis stays
DB-only. Staging now treats DB-only analysis columns as operational state to
carry forward — column-granular preservation, not a whole-table copy, so the
file projection remains authoritative for which skills exist.

## Verification status

- `packages/core`: 59 files / 642 tests green (including the new assertions).
- Desktop suite: full `pnpm test -- --run` run (679 files) green.
- ESLint clean on touched files.
- Remaining: user re-indexes on the fixed build and the index survives the
  next `catalog-rebuilt` startup (deploy-time check).

## Known limitations

- If the live database is unreadable (corruption), preservation is skipped —
  nothing readable to preserve.
- Analysis for skills deleted from canonical files is not resurrected.
- The 2026-09-03 23:29–23:44 index run destroyed by the 2026-09-04 10:55
  rebuild is unrecoverable (the replaced database file is not archived);
  re-index required once on the fixed build.
