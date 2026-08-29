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
