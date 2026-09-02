# Implementation — Startup catalog fingerprint fast path

## Shipped

- `packages/core/src/canonical-storage-fingerprint.ts` (new):
  - `computeCanonicalStagingFingerprint(dataPath)` — sorted, allow-listed
    stat walk over the staging input set (prompt-graph root entries +
    `CANONICAL_RESOURCE_DOMAINS` + `assets`), digesting relative path, type,
    size, floor(mtimeMs), and symlink targets. Symlinks are never followed.
    Empty subtrees and allow-listed-but-missing roots both digest as
    `absent` because staging reads files only — a present-but-empty domain
    stages identically to a missing one (`childBundlePaths` returns `[]`
    for both). OS metadata names and tolerated domain metadata
    (mcp/plugins metadata files, rules empty metadata dirs) are skipped.
  - Marker I/O: `canonicalReconcileMarkerPath`, `readCanonicalReconcileMarker`
    (null for missing/corrupt/unknown kind/version/malformed hashes),
    `writeCanonicalReconcileMarker` (atomic temp+rename under
    `<root>/cache/`).
- `packages/core/src/canonical-storage-shadow.ts`: exported
  `CANONICAL_RESOURCE_DOMAINS` (now consumed by `bundleCatalogRecords`),
  `CANONICAL_DOMAIN_METADATA_FILES`, and
  `CANONICAL_DOMAIN_EMPTY_METADATA_DIRECTORIES` so the fingerprint walk and
  staging enumerators share one domain list.
- `apps/desktop/src/main/services/canonical-storage-self-heal.ts`:
  - `evaluateCanonicalCatalogFastPath` (exported): marker read → fingerprint
    compare → `readCatalogHashes` compare; any error or mismatch returns
    `null`.
  - `reconcileCatalogWithMaintenance` consults the evaluator after journal
    recovery and the clients-closed assertion; a hit returns `current`
    without staging. Both slow-path outcomes (`current` and `rebuilt` after
    `publishCatalog` verification) record a fresh marker.
    `reconcileCanonicalStorageCatalog` accepts an optional
    `evaluateFastPath` for tests/telemetry.
  - Marker write failures warn and never fail the reconcile.

## Verification

- New: `packages/core/tests/canonical-storage-fingerprint.test.ts` (11
  tests — determinism across moved roots, size/mtime/add/remove/root
  sensitivity, symlink retarget without following, ignored non-staging
  files incl. operational DB/temp DBs/OS metadata/`.trash`/legacy
  markers/`agent-appearance`, tolerated domain metadata, non-directory
  root rejection, marker round-trip/corruption/version-gate/atomicity).
- New: `apps/desktop/tests/unit/main/canonical-catalog-reconcile-fingerprint.test.ts`
  (6 tests — fast hit on unchanged restart via injected evaluator, mtime
  touch → staged path + marker refresh, skill republish on disk → rebuild,
  DB-only catalog drift → rebuild, corrupt marker → staged path + rewrite,
  non-staging mutations keep the fast path).
- Regression: `canonical-storage-self-heal.test.ts` (5),
  `canonical-storage-startup.test.ts` (11),
  `canonical-storage-recovery.test.ts`,
  `database-startup-integrity.test.ts`, `canonical-reconcile-memo.test.ts`,
  `upgrade-backup-startup.test.ts`, `settings-startup.test.ts` all green;
  core suite 636/636; desktop typecheck + eslint clean; Prettier applied.

## Decisions recorded during execution

- The fingerprint uses an allow-list walk (not a full-tree walk with
  exclusions) keyed off the shared domain constant: any future staging
  input added to the domain list is automatically covered, and unknown
  files outside the allow-list cannot cause a false `current`.
- Fast path keeps the full `quick_check` inside `readCatalogHashes` as
  database-side verification; removing it is a possible later trim.

## Follow-ups (not in this change)

- Runtime publication paths could refresh the marker directly so an
  editing session's next boot also skips staging.
- `CanonicalSkillDB.reconcileCanonicalWorkspaces` (per-skill bundle
  hydration inside first `initDatabase`) remains a per-boot cost; its memo
  is in-memory only. Persisting or deferring it is a separate change.
- Creating the window before `ensureCanonicalStorageAuthorityOnStartup`
  would require a main-ready renderer gate plus solving geometry restore
  without opening the database during reconcile (lease/VFS conflict);
  recorded as the next startup-latency step if batch-1 gains prove
  insufficient.
