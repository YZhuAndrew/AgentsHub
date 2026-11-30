# Spec Delta: Rule source symlink following (rules)

## Modified Requirements

### R1: Staging must read rule sources through symlinks

**ADDED scenario — symlinked rule source:**

- **GIVEN** a rule record whose `targetPath` (or managed path / version file
  path) is a symlink resolving to a regular file within the size limit
- **WHEN** canonical storage staging reads the rule record
- **THEN** the read succeeds and the pointed-to content is used
- **AND** nothing is written through the symlink.

**ADDED scenario — dangling symlinked rule target:**

- **GIVEN** a rule record whose `targetPath` is a symlink whose target does
  not exist
- **WHEN** canonical storage staging reads the rule record
- **THEN** the read is treated as missing (undefined), matching the existing
  `target-missing` placeholder semantics, instead of failing staging.

**PRESERVED scenario — symlink cycle or unreadable target:**

- **WHEN** the symlink cannot be resolved (cycle, permission error)
- **THEN** staging fails loudly with the read error (only ENOENT maps to
  "missing").

**PRESERVED scenario — internal canonical payload strictness:**

- Canonical bundle payload readers (skill packages, rule bundle documents,
  container metadata) continue to reject symlinks; only external rule source
  reading follows them.

## Verification

- `apps/desktop/tests/unit/main/canonical-storage-projector.test.ts`: staging
  with a symlinked rule target succeeds; staging with a dangling symlink
  target yields the placeholder-skip behavior without error.
- Real-data check recorded in `implementation.md`: staging with the live
  rules database (which contains the iCloud vault symlink records) completes
  successfully.
