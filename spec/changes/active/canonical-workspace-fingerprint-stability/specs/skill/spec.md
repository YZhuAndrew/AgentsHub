# Spec Delta — Canonical workspace fingerprint stability

## ADDED Requirements

### Requirement: Package fingerprints exclude hydration bookkeeping

Skill package directory scans (fingerprints and package file listings) MUST
exclude the canonical hydration marker `.canonical-bundle-hash`. A
republish-then-hydrate cycle MUST NOT change the computed fingerprint.

#### Scenario: Marker content changes after republish

- **WHEN** only `.canonical-bundle-hash` differs between two scans of the
  same package
- **THEN** the computed fingerprints are equal

#### Scenario: Real package content changes

- **WHEN** a package file's content changes
- **THEN** the computed fingerprint changes

### Requirement: Binary fingerprint entries are realm-safe

`buildPackageManifestEntrySync` MUST accept binary entry data by internal
slot (`ArrayBuffer.isView`) rather than prototype-chain `instanceof`, so
cross-realm environments cannot silently drop every entry.

### Requirement: Detail page auto-sync runs once per skill

The skill detail page MUST NOT auto-run `syncSkillFromRepo` more than once
per skill per mounted detail view, regardless of `updated_at` churn.

#### Scenario: Sync updates the skill row

- **WHEN** the auto-sync changes the row and the effect re-runs
- **THEN** the re-run resolves content from the store without syncing again

## ADDED Requirements (residual sweep, 2026-08-29)

### Requirement: Every package scanner excludes the hydration marker

All package file inventories that feed canonical storage artifacts —
including the desktop canonical storage projector, not only fingerprinting —
MUST exclude `.canonical-bundle-hash`. Two projections of the same unchanged
skill MUST be byte-identical.

#### Scenario: Projector scans a hydrated workspace

- **WHEN** the canonical storage projector collects package files for a
  skill whose workspace contains `.canonical-bundle-hash`
- **THEN** the shadow package inventory lists only real package content

### Requirement: Canonical skill publication skips unchanged state

`publishCanonicalSkill` MUST NOT create a new bundle revision when the
portable skill document (excluding row-level `updated_at` bookkeeping), the
version set, and the collected package file hashes all equal the current
bundle. A no-op DB mutation MUST NOT bump the revision or rewrite the
workspace.

#### Scenario: No-op update

- **WHEN** the DB re-stamps `updated_at` but no persisted field changes
- **THEN** the bundle revision and content hash stay unchanged

#### Scenario: Repeated identical metadata update

- **WHEN** the same field value is written twice
- **THEN** only the first write publishes; the second is skipped

#### Scenario: Package content changes

- **WHEN** a workspace package file changes and a mutation publishes
- **THEN** the new bundle carries the updated package file content

### Requirement: All fingerprint entry hashing is realm-safe

`getEntryContentHash` (used by `computeDirectoryFingerprint`) MUST accept
binary entry data via `ArrayBuffer.isView`, matching
`buildPackageManifestEntrySync`. A foreign-realm `Uint8Array` MUST produce
the same fingerprint as a host-realm `Uint8Array` with identical bytes.
