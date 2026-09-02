# Implementation — Canonical workspace fingerprint stability

## Shipped

- `.canonical-bundle-hash` excluded from package directory scans (shared
  ignore list), breaking the republish → hydrate → fingerprint-change →
  sync → republish loop at its source.
- Fingerprint entry builder accepts binary data via `ArrayBuffer.isView`
  (realm-independent); fixes silent empty-string fingerprints in
  cross-realm environments.
- Detail page auto repo-sync is ref-guarded to once per skill per mounted
  view.

## Verification

- `packages/shared` node:test suite: green (incl. 2 new tests)
- `packages/core`: 56 files / 592 tests green
- desktop `skill-repo-fingerprint.test.ts`: 2 passed (marker stability via
  the real walker on a temp directory; content sensitivity)
- desktop detail-page suites: 43 tests green; typecheck + lint clean
- Full desktop suite: 638 files green (run in progress at commit time,
  re-verified before release)

## Field evidence

- `sample` of the main process: sustained 33–91% CPU with the archify
  detail page open, system-wide jank.
- `skills` row diff 6 s apart: `directory_fingerprint` changed
  (`1dfd882b…` → `5ed1e0ad…`), `updated_at` bumped.
- Bundle manifest diff 6 s apart: revision 1431 → 1435, only
  `skill.json` `updatedAt` changed; `.skill-sources-*` staging dirs created
  per iteration.

## Residual sweep (2026-08-29)

A full-application infinite-loop audit found three residuals of the same
defect family:

- `canonical-storage-projector.ts` package inventory included the marker
  (second scanner; would re-poison checkpoint bytes / any future
  compare-then-reproject consumer).
- `getEntryContentHash` still used realm-fragile `instanceof Uint8Array`
  (the c80cb620 fix only covered `buildPackageManifestEntrySync`).
- `publishCanonicalSkill` had no unchanged guard: any DB mutation —
  including no-op writes that only re-stamp `updated_at` — bumped the
  revision and rewrote the workspace. This was the amplifier that made the
  original loop perform real disk writes every iteration; it also remains
  a loop hazard for any future consumer that re-writes identical state.

Shipped: projector marker exclusion, realm-safe `getEntryContentHash`,
`publishCanonicalSkill` unchanged-skip guard (portable skill minus
`updated_at`, versions, package payload hashes).

## Residual verification

- `packages/shared` node:test: 52 pass (incl. foreign-realm fingerprint
  equality test via `node:vm`)
- `packages/core`: 56 files / 593 tests green (incl. 3 new publish-guard
  scenarios: no-op update, repeated identical update, package content
  change; plus workspace hydration suite)
- desktop projector suite: 14 pass (incl. marker exclusion at root and
  nested paths)
- Full desktop suite: 639 files / 5740 tests green; typecheck + lint clean
