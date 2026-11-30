# Proposal: canonical-domain-os-metadata-tolerance

## Why

On 2026-10-12 a user's installed desktop app (v0.8.5) entered a data-recovery
loop at startup. `startup.log` shows the root cause:

```
startup:canonical_storage_authority status="recovery-required"
error: "canonical skills entry is invalid: .DS_Store"
```

macOS Finder dropped a `.DS_Store` file into `data/skills/` when the user
browsed the folder. The canonical storage validation
(`childBundlePaths` in `packages/core/src/canonical-storage-shadow.ts`) treats
every non-directory entry that is not in the per-domain metadata whitelist as
invalid, so the whole canonical shadow read failed, startup flagged
`recovery-required`, and the DataRecoveryDialog was offered.

The offered "restore from current SQLite database" action then always failed
with `Canonical file authority does not require recovery`, because the
recovery path validates the Prompt canonical graph (which was healthy) instead
of the stricter shadow scan that failed. The user was trapped: the dialog kept
reappearing while every visible action failed. User data was never damaged,
but the app was unusable and the user was one click away from "restoring" an
older 4-prompt backup over a healthy 293-skill catalog.

`packages/core/src/storage-inventory.ts` documents the project invariant:
`OS_METADATA_FILE_NAMES` (`.DS_Store`, `Thumbs.db`) must be tolerated by every
storage inventory traversal and never counted as workspace content. Six other
traversals (`resource-bundle`, `canonical-skill-library`,
`skill-resource-schema`, `plugin-resource-schema`, canonical plugin library,
plugin package materialization) already follow it. `childBundlePaths` is the
one walker that does not.

## Scope

- In scope: `childBundlePaths` tolerates `OS_METADATA_FILE_NAMES` file entries
  inside canonical domain directories (`skills`, `rules`, `mcp`, `plugins`,
  `agents`, `generations`); regression tests.
- Out of scope (recorded, not fixed here):
  - The startup/recovery validation mismatch: startup uses the strict shadow
    scan while `recoverCanonicalStorageAuthorityFromDatabase` gates on
    `readPromptCanonicalGraph` only, so a strict-scan failure with a healthy
    prompt graph still offers a restore action that can only refuse. Changing
    that gate alters recovery semantics and needs a separate decision.
  - Hidden directories inside domain roots remain invalid (a directory named
    `.DS_Store` still fails bundle validation).
  - Windows `desktop.ini` is not in `OS_METADATA_FILE_NAMES`; extending the
    shared set is a separate decision.

## Risks

- Tolerating more entries weakens corruption detection. Mitigated by limiting
  the tolerance to regular files whose names are in the existing shared
  `OS_METADATA_FILE_NAMES` set; every other non-directory entry still fails
  validation (covered by the preserved `not-a-bundle` regression test).
- Fingerprint/manifest consumers: skipped entries were never valid bundle
  inputs, so counts and digests are unchanged for valid storages.
