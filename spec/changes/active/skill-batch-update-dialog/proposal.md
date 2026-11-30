# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-SKILL-BATCH-UPDATE-001`
- Exit condition: after a bulk update check, users can see which skills have
  updates, multi-select them, run the batch update with visible per-item
  progress, and receive explicit success/failure notifications with per-item
  reasons.

## Why

The library "check all updates" action (`checkAllSkillUpdates`) only produces
a count toast plus scattered "update available" badges on cards. The batch
bar "update selected" (`batchUpdateSelectedSkills`) updates whatever is
selected with no pre-confirm list, no progress, and no per-item outcome:
conflicts, local modifications, and safety-review-required results are
silently counted as failures. Users cannot see what will change, cannot
follow the update as it runs, and cannot tell why an item failed.

## Scope

- In scope:
  - Store: extend `batchUpdateSelectedSkills(skillIds, options)` with
    `overwriteLocalChanges`, per-item `requestId` passthrough, an
    `onProgress` callback, and per-item result records (status + reason)
    while keeping the existing `succeeded`/`failed` return shape.
  - Store: optional `onProgress(done, total)` for `checkAllSkillUpdates`.
  - Renderer: new `SkillBatchUpdateDialog` (list → multi-select confirm →
    per-item progress with live package-operation phase labels → result
    panel), reusing the SkillBatchDeployDialog shell pattern.
  - Wiring: auto-open the dialog after a bulk check that finds updates; a
    persistent "updates available (N)" header button; the batch-bar update
    action routes through the dialog.
  - i18n copy in all 7 locales.
- Out of scope:
  - Deep integration of the safety-review queue into the batch dialog;
    `safety-review-required` items are reported as "needs individual
    confirmation" and the user updates them from the detail page (assumption
    2, user not reachable during planning; revisit if objected).
  - Changing check semantics, source resolution, or the update execution
    pipeline in the main process.
  - SkillStore (market) batch update flow: it already has its own confirm
    dialog and review queue.

## Risks

- `batchUpdateSelectedSkills` is an existing store contract; the return
  shape must stay backward compatible for existing callers/tests.
- Sequential per-item updates can be slow (git clone per skill); the dialog
  must stay responsive and cancellable between items (cancel stops before
  the next item, not mid-item).
- Two planning assumptions were made without user confirmation (auto-open
  entry; overwrite checkbox + skip-needs-confirm conflict handling). They
  are reversible UI decisions, recorded here for review.

## Rollback Thinking

The store change is additive (optional parameter, extended return object).
The dialog is a new component plus small SkillManager wiring; reverting the
component, wiring diffs, and i18n keys restores the old behavior.

## Related Records

- Issue: none (user-reported UX gap, 2026-09-06).
- Related active changes: `skill-source-update-clone-reuse` (requestId
  progress plumbing reused here).
- Stable docs: `spec/knowledge/behavior/` skill source update behavior (no
  semantic change to checks or updates).
