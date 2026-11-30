# Implementation: canonical-domain-os-metadata-tolerance

## Shipped

- `packages/core/src/canonical-storage-shadow.ts`: `childBundlePaths` now
  skips regular files named in `OS_METADATA_FILE_NAMES` (`.DS_Store`,
  `Thumbs.db`) inside canonical domain directories, matching the documented
  invariant in `storage-inventory.ts` and the behavior of the six other
  storage traversals.
- `packages/core/tests/canonical-storage-shadow.test.ts`: new regression test
  "tolerates OS metadata files inside canonical domain directories".

## Incident handling on the affected installation (2026-10-12)

- Backed up `data/prompthub.db` (67,870,720 bytes) to
  `~/prompthub-backups/prompthub-20261012-pre-recovery.db` plus
  `.authority-state.json` / `.layout-state.json` before any mutation.
- Deleted `data/skills/.DS_Store`, the two orphaned
  `.prompthub-restore-stage-9d63301e-*` directories left by the interrupted
  restore attempts (~1.2 GB, copies of the untouched v0.8.4 upgrade safety
  point), and confirmed `backups/recovery/journals/` was empty.
- Relaunched the app: startup logged `already-canonical`, workspace bootstrap
  OK (8 prompts / 3 folders / 10 versions), no recovery candidates. No user
  data was lost at any point.

## Verification

- Regression test confirmed red on the unpatched walker (fails with the
  production error `canonical skills entry is invalid: .DS_Store`) and green
  after the fix.
- `packages/core`: 60 files / 653 tests passed.
- Desktop `canonical-storage-authority`, `database-historical-canonical-rebuild`,
  `canonical-storage-projector` suites: 3 files / 29 tests passed.

## Follow-ups

- Recovery-gate mismatch: when startup flags `recovery-required` from the
  strict shadow scan but the Prompt graph is healthy, the dialog offers
  "restore from current SQLite database", whose handler refuses with
  `Canonical file authority does not require recovery`. Deciding whether that
  action should rebuild all domains from the catalog or the dialog should
  suppress the source is a recovery-semantics change and needs direction.
- The fix reaches installed builds with the next packaged release; until then,
  a `.DS_Store` re-created by Finder in `data/skills/` can reproduce the
  recovery dialog (removing the file clears it).
