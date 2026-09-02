# Proposal — Skill install-status batch: reuse platform activation states

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-SKILL-PERF-001` (the Skills library page must not
  issue redundant per-skill filesystem work for per-platform state)
- Exit condition: the batch status handler reads each platform activation
  state file once per batch (not once per skill), with regression tests.

## Why

The Skills page defers a `skill:getMdInstallStatusBatch` call over every
installed skill. The main-process handler resolves each skill independently,
and each resolution calls `readPlatformActivationState(platform)` for **every
supported platform (38)**. The activation state files are the same for every
skill in the batch, so a library of N skills causes N×38 identical
file reads + JSON parses in the desktop main process. With realistic libraries
(50+ skills) that is thousands of redundant I/O round-trips per page visit,
saturating the main process event loop and delaying renderer IPC — observed
as Skills page jank/lag.

## Scope

- In scope:
  - `apps/desktop/src/main/services/skill-installer-platform.ts`: thread an
    optional preloaded activation-state map through
    `getSkillMdInstallStatusForSkill` / `getSkillMdInstallStatusDetailsForSkill`
    and expose a batch prefetch helper.
  - `apps/desktop/src/main/ipc/skill/platform-handlers.ts`: the batch handler
    prefetches once and reuses.
  - Unit tests proving per-batch single-read behavior.
  - (Extended after field testing) Renderer gallery: the Skills library
    gallery view rendered every card of the current page at once (up to 100
    complex cards) and replayed mount animations for re-entering cards, so
    scrolling stayed janky even with the main-process fix. The gallery is now
    row-virtualized following the mandated `@tanstack/react-virtual` pattern
    (`spec/knowledge/structure/desktop-frontend-performance.md`), and the
    card mount animation was removed.
  - (Extended after field testing, second report) Skill detail page: the
    content scroll handler called setState on every scroll event, re-running
    the large SkillFullDetailPage render body per frame. Visibility updates
    are now ref-guarded (zero setState while visibility is unchanged) via
    `useBackToTopVisibility`.
- Out of scope:
  - The per-skill `getSkillMdInstallStatus` existence scans (genuinely
    per-skill paths).
  - Renderer store changes.

## Risks

- Stale activation state within a single batch call: not possible — the map
  is prefetched once per call and discarded; installs/uninstalls still read
  fresh state.

## Rollback Thinking

Pure refactor with an optional parameter; revert restores per-skill reads.
