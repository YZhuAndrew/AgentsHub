# Spec Delta: Canonical Storage / Skill Analysis Preservation

## ADDED Requirements

### Requirement: Catalog rebuilds preserve DB-only skill analysis fields

When a canonical storage database is staged from canonical files and replaces
the live database (catalog reconcile, self-heal, checkpoint publication,
projector publication), the staged database MUST carry forward the skill AI
category-analysis columns (`ai_categories`, `ai_analysis_summary`,
`ai_analyzed_at`, `ai_analysis_content_hash`) from the operational source
database for every skill id that exists in both databases.

#### Scenario: Rebuild keeps analysis for surviving skills

- Given the operational source database has analysis fields for skill `A`
- And the canonical files still contain skill `A`
- When the staged database replaces the live database
- Then skill `A` in the replacement database has the same four analysis values
  as before the rebuild

#### Scenario: Analysis for removed skills is not resurrected

- Given the operational source database has analysis fields for skill `X`
- And the canonical files no longer contain skill `X`
- When the staged database replaces the live database
- Then skill `X` does not exist in the replacement database

#### Scenario: Staging without an operational source

- When a canonical storage database is staged with no operational source
  database
- Then projected skills have no analysis fields, as before

### Requirement: Preservation is observable

`StageCanonicalStorageDatabaseResult` MUST report how many skill rows received
preserved analysis fields (`preservedSkillAnalysisFields`).
