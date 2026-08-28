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

### Requirement: Skills gallery renders only visible rows

The Skills library gallery view MUST virtualize its card grid (row
virtualization with `@tanstack/react-virtual`), keeping mounted DOM bounded
to visible plus overscan rows regardless of page size. Gallery cards MUST
NOT replay mount animations when rows re-enter the viewport during scroll.

#### Scenario: Large page rendered in the gallery

- **WHEN** the current page contains more skills than fit the viewport
- **THEN** only visible and overscan rows are mounted
- **AND** scrolling mounts/unmounts rows without replaying card entry
  animations

### Requirement: Detail page scroll path must not re-render per frame

The skill detail content scroll handler MUST NOT schedule React state
updates while the scroll position stays on the same side of the back-to-top
threshold; visibility flips exactly once per threshold crossing.

#### Scenario: Continuous scrolling within one visibility state

- **WHEN** the user scrolls continuously without crossing the threshold
- **THEN** no component re-render is scheduled for those scroll events
