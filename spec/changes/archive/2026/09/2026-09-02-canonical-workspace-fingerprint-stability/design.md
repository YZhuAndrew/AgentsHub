# Design — Canonical workspace fingerprint stability

## Approach

- `shouldIgnoreSkillDirectoryEntry` (shared) adds `.canonical-bundle-hash`
  to the generated/bookkeeping file names, next to `.DS_Store`/`Thumbs.db`.
  This is the single choke point used by package walkers, fingerprinting,
  and package listings.
- `buildPackageManifestEntrySync` (shared) uses `ArrayBuffer.isView(entry.data)`
  instead of `instanceof Uint8Array` (prototype-chain checks break across
  realms and silently produce the empty-string fingerprint).
- `SkillFullDetailPage` keeps `autoSyncedSkillIdsRef` (a `Set<string>` ref);
  the resolve effect calls `syncSkillFromRepo` only on the first run per
  skill id and otherwise resolves preview content from the current store row.

## Affected modules

- `packages/shared/utils/skill-identity.ts`
- `packages/shared/utils/skill-source-update.ts`
- `apps/desktop/src/renderer/components/skill/SkillFullDetailPage.tsx`
- Tests: `packages/shared/tests/skill-identity.test.ts` (node:test),
  `apps/desktop/tests/unit/main/skill-repo-fingerprint.test.ts` (real temp
  directory through the real walker)

## Tradeoffs

- Stored fingerprints that included the marker reconcile once (one extra
  republish per skill, spread over natural usage) and become stable and
  comparable with remote baselines afterwards.

## Verification

- `packages/shared`: `node --experimental-strip-types --test` suite green
  (2 new predicate tests)
- `packages/core`: 56 files / 592 tests green
- desktop: `skill-repo-fingerprint.test.ts` green (marker stability via real
  walker; content sensitivity), detail page suites green, typecheck + lint
  clean; full desktop suite re-run in flight

## Residual sweep design (2026-08-29)

- `canonical-storage-projector.ts` gains `IGNORED_PACKAGE_FILES` containing
  `.canonical-bundle-hash`, checked next to `IGNORED_PACKAGE_DIRECTORIES`
  and `OS_METADATA_FILE_NAMES` in `collectPackageFiles`. The core-side
  canonical Skill collector already excluded the marker; the projector was
  the second scanner the first fix missed.
- `getEntryContentHash` in `packages/shared/utils/skill-identity.ts` now
  uses `ArrayBuffer.isView(entry.data)`, matching the sibling fix in
  `buildPackageManifestEntrySync`.
- `publishCanonicalSkill` gains an unchanged-skip guard
  (`isCanonicalSkillPublicationUnchanged`): portable skill comparison key
  (portable projection minus `updated_at`), sorted version JSON, and
  package payload `{path, size, sha256}` compared against
  `readSkillResourceBundle().packageFiles` (normalized paths, OS metadata
  filtered). This mirrors the unchanged guards the plugin, MCP, agent, and
  rule canonical libraries already have; the skill library was the only
  domain without one, which is what made the original loop spin fast
  (every iteration performed a real materialize + hydrate).

### updated_at exclusion rationale

`BaseSkillDB.update` re-stamps `updated_at` unconditionally, including
no-op writes. The plugin guard works without this because plugin library
writes carry caller-owned documents; skill writes go through the DB layer.
Comparing `updated_at` would make the guard inert; excluding it means the
bundle keeps the timestamp of the last real change, which is the same
semantics the other canonical domains already produce. Bundle
`updated_at` therefore trails the DB row across no-op writes and
reconciles on the next real change.
