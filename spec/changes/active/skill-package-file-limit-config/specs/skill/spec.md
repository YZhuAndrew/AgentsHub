# Skill Package Limits Delta

## ADDED Requirements

### Requirement: Canonical Skill import enforces a single-file size limit of 64 MB by default

The canonical Skill package collector SHALL reject any package whose individual
file exceeds the configured single-file limit, and the default limit SHALL be
64 MB.

#### Scenario: Package containing an oversized media file

- GIVEN a Skill package containing a file larger than the configured limit
- WHEN the package is published to the canonical Skill library
- THEN the publication fails with a single-file size limit error
- AND no partial bundle is written

#### Scenario: File exactly at the limit

- GIVEN a Skill package whose largest file is exactly the configured limit
- WHEN the package is published
- THEN the publication succeeds and the bundle contains the file

### Requirement: Single-file limit errors identify the file, its size, and the limit

The error message SHALL contain the offending file's package-relative path, its
human-readable size, and the human-readable configured limit.

#### Scenario: Error message content

- GIVEN a configured limit of 64 MB
- AND a package file `cases/demo/demo.mp4` of 67.1 MB
- WHEN the publication fails the single-file check
- THEN the error message contains `cases/demo/demo.mp4`, the file size, and
  the 64 MB limit

### Requirement: Single-file limit is user-configurable

Users SHALL be able to configure the single-file limit in Settings as an
integer number of megabytes, clamped to 1–1024, defaulting to 64. The
configured value SHALL be applied to canonical Skill publications in the
desktop main process at startup, after settings change, and after the app
database is replaced.

#### Scenario: User raises the limit and imports a large package

- GIVEN the user sets the limit to 128 MB in Skill Settings
- WHEN a package with a 100 MB file is imported from GitHub
- THEN the import succeeds

#### Scenario: Invalid or missing stored values fall back to the default

- GIVEN the stored setting is absent, non-numeric, or out of range
- WHEN the main process reads the setting
- THEN the clamped/default value is used and no error escapes to startup

#### Scenario: Limit applies without restart

- GIVEN the app is running with the default limit
- WHEN the user saves a new limit in Settings
- THEN subsequent imports use the new limit immediately
