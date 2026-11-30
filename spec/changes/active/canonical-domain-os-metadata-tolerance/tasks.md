# Tasks: canonical-domain-os-metadata-tolerance

- [x] Diagnose the recovery loop from `startup.log` and on-disk state
      (`data/skills/.DS_Store`, orphaned `.prompthub-restore-stage-*` dirs,
      empty restore journal); back up `prompthub.db` before touching anything.
- [x] Remove the Finder artifact and orphaned restore staging from the
      affected installation; relaunch and confirm
      `startup:canonical_storage_authority status="already-canonical"` with
      prompt/workspace bootstrap OK.
- [x] Write failing regression tests for R1 (`.DS_Store` in `skills`,
      `Thumbs.db` in `rules`), confirming they fail on the unpatched walker
      with the production error.
- [x] Implement the `OS_METADATA_FILE_NAMES` tolerance in `childBundlePaths`.
- [x] Run the full `packages/core` suite (653 passed) and the desktop
      canonical storage suites (29 passed).
- [x] Record the follow-up validation-mismatch deadlock (strict shadow scan
      vs prompt-graph gate in `recoverCanonicalStorageAuthorityFromDatabase`)
      as out-of-scope in `proposal.md`.
