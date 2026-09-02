# Implementation — Skill source identity contract

## What shipped

- `packages/shared/types/skill.ts`: `RegistrySkill.source_id_ephemeral`
  marks a computed installed-source identity as matching-only.
- Renderer: `buildInstalledSkillSourceCandidate` sets the flag on computed
  identities; `buildRegistrySourceMetadata` (now exported) skips `source_id`
  for ephemeral identities; `buildRegistrySkillUpdateParams` passes
  `source_id: undefined` (untouched column); normalize steps that replace
  the identity clear the flag; `ensureRegistrySkillSourceId` recomputes and
  clears for ephemeral input.
- Main process: `deriveSourceId` ignores ephemeral ids and derives from the
  request source fields (per-skill for remote-git via skill name, exact for
  zip/local/content).
- Startup repair: `packages/core/src/skill-source-identity-repair.ts`
  nulls `skills.source_id` rows matching the legacy repo-level
  `installed-source` predicate (http(s) URL, no branch/directory/canonical
  path, id equals the recomputed hash); wired into desktop `initDatabase()`
  before the authority-specific reconciliation AND into the shared
  `packages/core/src/database.ts` `initDatabase()` so CLI and self-hosted
  web share the repair; idempotent without a marker file.

## Deviations from design

- The exported surface grew by `buildRegistrySourceMetadata` (test access
  to the persistence-boundary decision).
- The `buildRegistrySkillUpdateParams` guard sits on the legacy
  `applyRegistrySkillUpdateToInstalledSkill` path, which currently has no
  callers (superseded by the package lifecycle). The changed condition is
  therefore not reachable through a public entry; recorded here as the
  required coverage-gap note, with a follow-up to delete the dead remote
  update path in a dedicated refactor.

## Verification

- `packages/core/tests/skill-source-identity-repair.test.ts`: 6/6 — poison
  repaired, catalog and local-path identities kept, discriminated rows
  kept, idempotence, unicode URL.
- `apps/desktop/tests/unit/stores/skill-source-identity-ephemeral.test.ts`:
  5/5 — flag on synthesized candidate, none on stored identity, metadata
  omission, baseline refresh writes `source_id: undefined`, normalize clears
  the flag.
- `apps/desktop/tests/unit/main/skill-package-lifecycle-source-identity.test.ts`:
  1/1 — update with an ephemeral candidate on a poisoned-sibling database
  finalizes with the derived per-skill identity; the poisoned sibling stays
  intact. Red→green replay confirmed: reverting only the `deriveSourceId`
  guard fails the test with the lifecycle failure path.
- Related suites: skill store source checks / bulk update check / imported
  source lifecycle / persistence migration / registry selectors /
  db source id (35 tests), canonical install + remote git package (17).
- Full regression: `packages/core` 599/599, `apps/desktop` 5746/5746,
  shared/core/desktop `tsc` clean, touched-file eslint clean.

## Stable doc sync

- `spec/knowledge/behavior/skills.md` §2.1: persistence prohibition for
  synthesized identities and the startup repair contract (see converge
  notes below).
