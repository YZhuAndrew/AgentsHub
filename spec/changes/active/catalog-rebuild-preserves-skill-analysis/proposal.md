# Proposal: catalog-rebuild-preserves-skill-analysis

## Why

The skill AI category-analysis fields (`ai_categories`, `ai_analysis_summary`,
`ai_analyzed_at`, `ai_analysis_content_hash`) are DB-only derived metadata:
`SkillDB.updateAnalysisFields()` deliberately writes them without republishing
canonical skill files. However, the startup canonical-catalog reconcile treats
canonical files as the authority and can replace the live SQLite database with
a staged database projected from those files. Any DB-only state is destroyed by
that replacement, so every catalog rebuild wiped all skill index analysis.

User impact: repeatedly lost the entire skill index (observed 2026-09-01,
2026-09-02, 2026-09-03, 2026-09-04). The startup log shows 20
`startup:canonical_storage_authority status=catalog-rebuilt` events between
2026-08-28 and 2026-09-04, each coinciding with an index loss. Re-analysis
costs real AI tokens for the full inventory (260+ skills).

## Scope

- Preserve the four `ai_*` analysis columns across
  `stageCanonicalStorageDatabase` by carrying them forward from the operational
  source database, keyed by skill id.
- No schema change, no IPC change, no file-format change. Canonical files
  remain the sole authority for skill content/metadata; analysis stays DB-only.

## Risks

- Stale analysis carried forward for skills whose content changed: acceptable —
  this matches normal operation (content edits never clear analysis), and the
  stored `ai_analysis_content_hash` already gates incremental re-analysis.
- Skills removed from the canonical projection keep no analysis (row is gone);
  orphan ids in the source are ignored.

## Rollback

Revert the single staging change; rebuilds behave as before (analysis lost on
rebuild).
