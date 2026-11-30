# Skill Domain Delta

## ADDED Requirements

### FR-SKILL-BATCH-UPDATE-001 Batch update review and execution UI

The skill library must surface update-check results as an actionable batch
update flow:

1. **Updates list.** After a bulk check, skills whose check status is
   `update-available` are listed in a dedicated dialog with name, current
   version, target version, and source. Skills with `conflict` or
   `local-modified` status are listed with a "needs individual
   confirmation" badge and are only selectable when the user enables
   "overwrite local changes".
2. **Multi-select confirm.** The user selects any subset (default: all
   selectable rows), and confirms via an "Update selected (N)" action that
   is disabled when nothing is selected.
3. **Progress.** During execution the dialog shows batch progress (X/N,
   current skill name) plus the live package-operation phase label for the
   in-flight item, and per-row status (pending / updating / success /
   failed / needs confirmation).
4. **Outcome notifications.** On completion the user gets success and/or
   error toasts with counts and a failure preview, and the result panel
   lists failed/needs-confirmation rows with reasons. The dialog
   auto-closes only when every selected item succeeded.

**Scenarios:**

- `FR-SKILL-BATCH-UPDATE-001-S1` Bulk check finds 2 update-available
  skills → dialog auto-opens listing exactly those 2 rows, both selected.
- `FR-SKILL-BATCH-UPDATE-001-S2` User deselects one row → only the other
  is updated; progress shows 1/1; success toast; auto-close.
- `FR-SKILL-BATCH-UPDATE-001-S3` An item's update throws (e.g. source
  unavailable) → row marked failed with the error reason; batch continues
  with remaining items; error toast with preview; dialog stays open
  showing the result panel.
- `FR-SKILL-BATCH-UPDATE-001-S4` An item returns
  `safety-review-required` → row marked "needs individual confirmation"
  (not silently failed); hint points to the detail-page review flow.
- `FR-SKILL-BATCH-UPDATE-001-S5` A `conflict` row exists and "overwrite
  local changes" is unchecked → row shows the badge and cannot be
  selected; checking the box makes it selectable; when selected and
  confirmed it updates with `overwriteLocalChanges: true`.
- `FR-SKILL-BATCH-UPDATE-001-S6` No skills have updates → dialog (if
  opened via the header button) shows an empty state, not an error.

### FR-SKILL-BATCH-UPDATE-002 Update entry points

1. A persistent header button "updates available (N)" appears in the
   library view whenever N > 0 known update-available/conflict statuses
   exist, opening the dialog.
2. The bulk check completion auto-opens the dialog when at least one
   update-available (or conflict) skill was found.
3. The library batch bar "update selected" opens the dialog preselecting
   the selected skills that have an update status instead of updating
   directly.

## MODIFIED Requirements

### Store contract: `batchUpdateSelectedSkills`

Signature becomes `batchUpdateSelectedSkills(skillIds, options?)` where
options are `{ overwriteLocalChanges?: boolean; onProgress?: (p: { index;
total; skillId; skillName }) => void }`. The return keeps `succeeded` and
`failed` id arrays and adds `itemResults: Array<{ skillId; skillName;
status: "updated" | "up-to-date" | "conflict" | "local-modified" |
"safety-review-required" | "failed"; reason?: string }>`. Each item runs
with its own `requestId` so package-operation progress events are
attributable.

### Store contract: `checkAllSkillUpdates`

Accepts an optional `onProgress(done: number, total: number)` callback
invoked after each per-skill check completes. Existing return shape and
status bookkeeping are unchanged.
