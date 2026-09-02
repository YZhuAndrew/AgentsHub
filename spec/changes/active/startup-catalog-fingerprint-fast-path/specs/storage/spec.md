# Spec Delta — Storage (canonical catalog reconcile)

## ADDED Requirements

### FR-BOOT-001: Fingerprint fast path for catalog reconcile

**Requirement:** When the canonical storage authority already exists, startup
catalog reconciliation must first attempt a fingerprint fast path: if a
valid reconcile marker records both (a) a filesystem fingerprint of the
canonical staging input set and (b) the database catalog hashes from the last
verified reconcile, and the current filesystem fingerprint and current
database catalog hashes both still match the marker, reconciliation must
return `current` without staging a database from the filesystem.

**Scenario: unchanged restart**

- **WHEN** the previous boot completed a verified reconcile (marker written)
  and nothing under the canonical staging input set or the database catalog
  changed since
- **THEN** `reconcileCanonicalStorageCatalog` returns `{ status: "current" }`
  without invoking `stageCanonicalStorageDatabase`

**Scenario: canonical file changed**

- **WHEN** any file inside the staging input set changed (content, size,
  mtime, added, or removed)
- **THEN** the fingerprint no longer matches the marker and reconciliation
  runs the existing staged comparison, returning `current` when database and
  filesystem still agree, or `rebuilt` after republishing; either way the
  marker is refreshed

**Scenario: database drifted from the marker**

- **WHEN** the filesystem matches the marker but the database catalog hashes
  differ (for example a stale external edit)
- **THEN** the fast path is skipped, the staged comparison detects the drift,
  and the database is rebuilt from the filesystem

**Scenario: marker absent, corrupted, or of an unknown version**

- **WHEN** no valid marker exists
- **THEN** reconciliation behaves exactly as before (staged comparison) and
  writes a fresh marker on success

**Scenario: non-staging data changes are ignored**

- **WHEN** only files outside the staging input set change (operational
  database and its sidecars, `.trash`, legacy markers, generated database
  backups, OS metadata files such as `.DS_Store`/`Thumbs.db`, and
  non-staging directories such as `agent-appearance/`)
- **THEN** the fingerprint fast path still applies

## NFR-BOOT-001: Fast-path cost

The fast path must be a stat-only walk (no file content reads, no hashing of
file contents) plus the existing `readCatalogHashes` database-side
verification.

## NFR-BOOT-002: Determinism

The fingerprint digest must depend only on the relative layout and stat
identity of staging inputs, not on the absolute path of the data root, so
moved or restored data directories with identical trees produce identical
fingerprints.
