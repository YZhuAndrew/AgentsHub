# Implementation — Resource bundle OS-metadata tolerance

## Shipped

- `readResourceBundle` treats declared OS-metadata payloads as optional and
  the inventory walk ignores OS-metadata entries; non-metadata payloads keep
  strict presence/size/hash verification.
- Skill/Plugin package enumerators and the desktop canonical storage
  projector no longer record `.DS_Store`/`Thumbs.db` as package files, so
  new manifests stay clean.

## Verification

- `cd packages/core && pnpm test`: 56 files / 591 tests passed
  (4 new verifier scenarios, 2 new enumerator scenarios)
- `apps/desktop` typecheck: passed; lint: 0 warnings
- `canonical-storage-authority.test.ts`: 9 passed

## Field report

Startup error `resource bundle missing payload: files/.DS_Store` from
`reconcileCanonicalWorkspaces` on the 0.8.4 local test build; the tolerance
repairs it without touching user data.
