# Spec Delta — Resource bundle OS-metadata tolerance

## ADDED Requirements

### Requirement: Bundle verification tolerates OS metadata

`readResourceBundle` MUST ignore payload entries whose file name is OS
metadata (`.DS_Store`, `Thumbs.db`): a declared-but-missing entry does not
fail verification, and a present entry is not verified. The bundle
inventory MUST NOT report OS-metadata entries as undeclared files.

#### Scenario: Declared OS-metadata payload is missing

- **WHEN** a manifest declares `files/.DS_Store` and the file is absent
- **THEN** `readResourceBundle` succeeds

#### Scenario: Undeclared OS-metadata file inside the bundle

- **WHEN** a `.DS_Store`/`Thumbs.db` exists inside the bundle directory
  without being declared
- **THEN** `readResourceBundle` succeeds

### Requirement: Non-metadata payload integrity is unchanged

A declared, non-metadata payload that is missing MUST still fail
verification.

### Requirement: Package enumerators exclude OS metadata

Skill and Plugin package file collection (canonical skill library, canonical
plugin library, plugin package snapshot/fingerprint, desktop canonical
storage projector) MUST NOT record OS-metadata file names as package files.

#### Scenario: Package source contains Finder artifacts

- **WHEN** a package directory contains `.DS_Store`/`Thumbs.db`
- **THEN** the collected package files and the published bundle payloads
  exclude them
