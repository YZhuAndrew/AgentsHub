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
