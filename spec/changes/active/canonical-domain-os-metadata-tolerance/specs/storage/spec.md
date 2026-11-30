# Spec Delta: Canonical domain OS metadata tolerance (storage)

## Modified Requirements

### R1: Canonical domain directory scans must tolerate OS metadata files

**ADDED scenario — Finder metadata inside the Skill domain:**

- **GIVEN** a canonical storage whose `data/skills/` directory contains a
  regular file named `.DS_Store`
- **WHEN** `readCanonicalStorageShadow` reads the storage
- **THEN** the read succeeds
- **AND** `.DS_Store` is not counted as a Skill bundle.

**ADDED scenario — Explorer metadata inside the Rules domain:**

- **GIVEN** a canonical storage whose `data/rules/` directory contains a
  regular file named `Thumbs.db`
- **WHEN** `readCanonicalStorageShadow` reads the storage
- **THEN** the read succeeds
- **AND** `Thumbs.db` is not counted as a Rule bundle.

**PRESERVED scenario — other stray files stay invalid:**

- **GIVEN** a canonical storage whose `data/skills/` directory contains a
  regular file not in `OS_METADATA_FILE_NAMES` (for example `not-a-bundle`)
- **WHEN** `readCanonicalStorageShadow` reads the storage
- **THEN** the read fails with `canonical skills entry is invalid`.

**PRESERVED scenario — directories named like OS metadata stay invalid:**

- **GIVEN** a directory (not a regular file) named `.DS_Store` inside a domain
- **WHEN** the domain is scanned
- **THEN** the entry is still treated as a bundle candidate and fails bundle
  validation, because tolerance only applies to regular OS metadata files.

**PRESERVED scenario — existing whitelist behavior unchanged:**

- Per-domain metadata files (`library.json` and siblings) and empty metadata
  directories (`.versions`, `projects`) keep their existing handling.
