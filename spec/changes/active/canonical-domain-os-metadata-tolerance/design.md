# Design: canonical-domain-os-metadata-tolerance

## Approach

Reuse the shared constant instead of inventing a new one:

- `packages/core/src/canonical-storage-shadow.ts`
  - import `OS_METADATA_FILE_NAMES` from `./storage-inventory`
  - in `childBundlePaths`, skip entries that are regular files (`entry.isFile()`)
    whose `entry.name` is in `OS_METADATA_FILE_NAMES`, before the existing
    per-domain metadata checks.

The `entry.isFile()` guard keeps directories named `.DS_Store` on the strict
path: OS metadata junk is always a regular file, while a directory with that
name has no legitimate story and must keep failing bundle validation.

## Affected modules

- `packages/core/src/canonical-storage-shadow.ts` — the only production change.
  `childBundlePaths` backs `readCanonicalStorageShadow`, which is used by the
  desktop startup authority check (`ensureCanonicalStorageAuthorityOnStartup`)
  and by shadow verification/publication paths. All consumers get the same
  tolerance; no caller needs changes.
- `packages/core/tests/canonical-storage-shadow.test.ts` — regression tests.

## Data / contract impact

- No schema, IPC, preload, or shared-type changes.
- No migration: storages that failed startup validation because of OS metadata
  files simply validate again; no stored data was ever written differently.
- Rollback: revert the single guard; behavior returns to strict rejection.

## Verification

- Red/green regression test in `canonical-storage-shadow.test.ts`
  (R1 added scenarios).
- Full `packages/core` suite and the desktop canonical storage suites.
- Live verification on the affected installation: after removing
  `data/skills/.DS_Store` (and before the code fix ships in a build),
  startup logged `already-canonical` with the full catalog intact
  (8 prompts / 3 folders / 293 skills).
