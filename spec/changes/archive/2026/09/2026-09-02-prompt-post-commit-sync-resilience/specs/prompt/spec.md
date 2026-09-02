# Spec Delta — Prompt post-commit sync resilience

## ADDED Requirements

### Requirement: Post-commit sync failures must not fail prompt update IPC

The `PROMPT_UPDATE` handler MUST return the updated prompt when
`db.update` commits and the subsequent workspace sync throws; the failure is
logged, not propagated.

#### Scenario: Workspace sync throws after a committed update

- **WHEN** the update commits and `syncPromptWorkspaceForPrompts` throws
- **THEN** the IPC resolves with the updated prompt row
- **AND** a subsequent `PROMPT_GET` returns the new values

### Requirement: Post-commit sync failures must not fail tag rename IPC

The `PROMPT_RENAME_TAG` handler MUST return success when `db.renameTag`
commits and the subsequent workspace sync throws.

#### Scenario: Workspace sync throws after a committed tag rename

- **WHEN** the rename commits and the targeted sync throws
- **THEN** the IPC resolves with `true`
- **AND** the persisted prompt carries the renamed tag
