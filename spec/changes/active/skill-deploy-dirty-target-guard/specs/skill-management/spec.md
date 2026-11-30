# Spec Delta: skill-management — deploy dirty target guard

## ADDED Requirements

### Requirement: deploy target inspection

The platform deploy pipeline SHALL inspect an existing deployment target
before removing it and classify it as one of:

- `absent` — the target path does not exist.
- `ours-symlink` — the target is a symbolic link (including a broken or
  self-referential one) that resolves to the canonical skill repo directory.
- `unmodified-copy` — the target is a real directory whose directory
  fingerprint equals the canonical directory fingerprint, OR whose fingerprint
  equals the `deployedFingerprint` recorded by the last AgentsHub deploy.
- `modified-copy` — the target is a real directory (or a non-directory entry)
  that does not satisfy `unmodified-copy`.

#### Scenario: symlink fast path

- **WHEN** the target is a symlink whose realpath equals the canonical dir
- **THEN** classification is `ours-symlink` without computing fingerprints

#### Scenario: untouched copy between deploys

- **WHEN** the target fingerprint equals the recorded `deployedFingerprint`
  even though the canonical fingerprint differs (a normal skill update)
- **THEN** classification is `unmodified-copy`

#### Scenario: externally edited copy

- **WHEN** the target fingerprint matches neither the canonical fingerprint
  nor the recorded `deployedFingerprint`, or no record exists
- **THEN** classification is `modified-copy`

### Requirement: guard blocks silent overwrite

The deploy pipeline SHALL NOT remove or replace a target classified as
`modified-copy` unless the caller explicitly passes
`overwriteDirtyTarget: true`.

#### Scenario: dirty target returned to caller

- **WHEN** a deploy hits `modified-copy` without `overwriteDirtyTarget`
- **THEN** the pipeline returns a result carrying
  `dirtyTarget: { targetPath, targetFingerprint, canonicalFingerprint }` and
  the target directory is left untouched

#### Scenario: confirmed overwrite

- **WHEN** a deploy retries with `overwriteDirtyTarget: true`
- **THEN** the pipeline proceeds with the existing install behavior

### Requirement: deployed fingerprint bookkeeping

After a successful deploy to a platform, the per-platform activation record
for the skill SHALL persist `deployedFingerprint` — the canonical directory
fingerprint observed at deploy time — and the activation state parser SHALL
tolerate records without the field.

#### Scenario: fingerprint recorded after copy deploy

- **WHEN** a copy-mode deploy succeeds
- **THEN** the platform activation record contains the canonical fingerprint
  as `deployedFingerprint`

### Requirement: renderer confirmation

Renderer deploy callers that receive a `dirtyTarget` result SHALL surface a
localized confirmation describing which target was modified, and only re-invoke
the deploy with `overwriteDirtyTarget: true` after explicit user confirmation.

#### Scenario: user declines overwrite

- **WHEN** the user dismisses the confirmation
- **THEN** the existing target stays on disk and the deploy is reported as
  cancelled for that platform
