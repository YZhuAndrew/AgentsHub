# Spec Delta — Skill source update check progress

## Domain

`specs/skill/spec.md`

## ADDED Requirements

### Requirement: Source update check emits progress

`FR-PROG-001`

When the main process materializes a remote git Skill package for an update
check (`getRemoteGitSkillPackageSnapshot` /
`getRemoteGitSkillPackageFingerprint`) and the request carries a
`requestId`, it SHALL emit `SkillImportProgressDetail` events (kind `scan`)
on `SKILL_PACKAGE_OPERATION_PROGRESS`:

- `phase: "staging"`, `message: "cloning-repository"`, with `clonePercent`
  whenever git reports object-transfer progress;
- `phase: "staging"`, `message: "downloading-repository-archive"` when the
  codeload fallback starts downloading;
- `phase: "scanning"`, `message: "reading-files"` before the package files
  are read for fingerprint/snapshot.

#### Scenario: check with correlation id reports clone progress

- Given a git-backed Skill source and a check request with `requestId`
- When the clone reports a transfer percentage
- Then a progress event with that `requestId`, `cloning-repository`, and the
  percentage is sent to the requesting webContents.

#### Scenario: check without correlation id stays silent

- Given a check request without `requestId`
- When the snapshot or fingerprint materializes
- Then no progress event is emitted and the operation result is unchanged.

### Requirement: Detail page surfaces check and update progress

`FR-PROG-002`, `FR-PROG-003`

The renderer source-update hook SHALL generate a correlation id per check
and per update apply, subscribe to package-operation progress, ignore events
whose id does not match the active operation, clear the progress when the
operation settles, and the detail header button SHALL show the mapped phase
text and clone percentage while checking or updating.

#### Scenario: progress reflects the live clone stage

- Given the user presses "Check Updates" on a git-backed Skill
- When clone progress events arrive for the check's correlation id
- Then the button shows the localized clone stage with the live percentage
  instead of the bare "Checking" label.

#### Scenario: stale events are ignored

- Given a finished check left a late progress event in flight
- When no check or update is active
- Then the header shows no progress state.
