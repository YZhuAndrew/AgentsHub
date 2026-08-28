# Spec Delta — Skill install-status batch reuse

## ADDED Requirements

### Requirement: Batch status resolution reads each platform state once

The `skill:getMdInstallStatusBatch` handler MUST read each platform's
activation state file at most once per batch invocation and reuse the parsed
state for every skill in the batch.

#### Scenario: Batch of multiple skills

- **WHEN** the batch handler resolves install status for N > 1 skills
- **THEN** each platform activation state file is read at most once for the
  whole batch
- **AND** the returned per-skill status maps equal the maps produced by
  independent per-skill resolution

### Requirement: Single-skill resolution semantics are unchanged

Calling `getSkillMdInstallStatusForSkill` without a preloaded state map MUST
behave exactly as before (fresh reads).

#### Scenario: Direct single-skill call

- **WHEN** the function is invoked without a state map
- **THEN** activation state is read from the platform state files as before
