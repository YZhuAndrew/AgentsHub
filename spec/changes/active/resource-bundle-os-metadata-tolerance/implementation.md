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

## Follow-up layer (workspace hydration)

Verification tolerance exposed the next consumer: skill/plugin resource
readers derive materialization lists (`packageFiles`) from the manifest, so a
poisoned manifest made `hydrateCanonicalSkillWorkspace` ENOENT on
`copyFileSync` (`.../data/skills/<id>/files/.DS_Store`). Both schema
projections (`skill-resource-schema.ts`, `plugin-resource-schema.ts`: package
and version-package roles) now skip OS-metadata entries as well.

- Regression test: hydration succeeds on a manifest that declares a removed
  `files/.DS_Store` (canonical-skill-workspace-hydration.test.ts)
- `cd packages/core && pnpm test`: 56 files / 592 tests passed
- core + desktop typecheck: passed

## Field report

Startup error `resource bundle missing payload: files/.DS_Store` from
`reconcileCanonicalWorkspaces` on the 0.8.4 local test build; the tolerance
repairs it without touching user data.
