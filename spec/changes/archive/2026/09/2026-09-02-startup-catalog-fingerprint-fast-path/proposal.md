# Proposal — Startup catalog fingerprint fast path

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-BOOT-001` (see `specs/storage/spec.md`)
- Exit condition: unchanged-data restarts skip catalog shadow staging entirely
  while every drift/tamper case still falls back to the verified rebuild path;
  desktop + core suites green.

## Why

Every boot, `ensureCanonicalStorageAuthorityOnStartup` runs
`reconcileCanonicalStorageCatalog`, which unconditionally stages a complete
SQLite database from the canonical filesystem (full prompt-graph parse with
SHA-256 verification of every file, full resource-bundle read/verify, an
entire DB rebuild, and several `quick_check` passes) only to compare two
catalog hashes and discard the staged copy when they match. On a
steady-state restart — nothing changed since the last verified boot — this is
pure waste on the critical path before the window is created, and its cost
grows linearly with library size.

## Scope

- In scope:
  - A persisted reconcile fingerprint marker under `<root>/cache/` recording
    the verified filesystem state (stat-walk digest over exactly the staging
    input set) plus the verified database catalog hashes.
  - A fast path in `reconcileCatalogWithMaintenance` that returns
    `current` when both the filesystem fingerprint and the database catalog
    hashes still match the marker, without staging.
  - Any mismatch, unreadable marker, unreadable database, or walk error falls
    back to the existing staged comparison path unchanged.
  - Marker write/refresh after every successful reconcile (`current` or
    `rebuilt`).
  - Shared `CANONICAL_RESOURCE_DOMAINS` constant so the fingerprint walk and
    the staging enumerators cannot drift apart.
- Out of scope:
  - Runtime publication paths refreshing the marker directly (an editing
    session still pays one full stage on the next boot; recorded as follow-up).
  - Weakening any existing integrity check (`quick_check` inside
    `readCatalogHashes`, graph validation, publication verification).
  - The skill/rule workspace reconcile memo (separate cost, separate change).

## Risks

- The filesystem fingerprint is stat-based (path, type, size, mtime, symlink
  target). Content rewritten while preserving size and mtime would be missed
  until the next genuine change; this requires deliberate local tampering
  that could equally edit the marker itself. Recorded as an accepted residual
  risk, same trust boundary as the rest of the local canonical store.
- Marker files written by a future format change must not be honored; the
  marker carries a `version` and unknown versions are ignored.

## Rollback Thinking

Revert the fast-path branch and marker writes; the marker is a cache artifact
under `cache/` and is safe to delete at any time. No schema, canonical file
format, or publication protocol changes.
