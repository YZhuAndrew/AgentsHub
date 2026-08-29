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
