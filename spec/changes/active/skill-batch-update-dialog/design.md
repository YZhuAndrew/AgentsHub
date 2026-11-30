# Design

## Approach

Reuse the two proven halves of the existing codebase:

- Execution/progress half (already exists): per-skill update via
  `updateInstalledSkillFromSource` → `runRegistryPackageOperation` → IPC
  `skill:runPackageOperation`, which emits `SKILL_PACKAGE_OPERATION_PROGRESS`
  keyed by `requestId`; renderer label mapping lives in
  `useSourceUpdateProgress.formatSourceUpdateProgressLabel`.
- Dialog half (pattern): `SkillBatchDeployDialog` — modal with multi-select
  Set state, sequential renderer-driven loop, inline progress bar, failure
  panel, layered toasts.

The new feature is a thin composition of the two, plus store-contract
extensions.

## Modules

| Module | Change |
| --- | --- |
| `apps/desktop/src/renderer/stores/skill/skill-registry-actions.ts` | extend `batchUpdateSelectedSkills` (options, per-item requestId, onProgress, itemResults); extend `checkAllSkillUpdates` (onProgress) |
| store type declarations (`skill.store` slices / `SkillRegistrySlice` type file) | signature updates |
| `apps/desktop/src/renderer/components/skill/SkillBatchUpdateDialog.tsx` | NEW: three-phase dialog (list / updating / result) |
| `apps/desktop/src/renderer/components/skill/useSkillManagerBulkActions.tsx` | auto-open callback after bulk check |
| `apps/desktop/src/renderer/components/skill/SkillManagerLibraryHeader.tsx` | persistent "updates available (N)" button; batch bar routes to dialog |
| `apps/desktop/src/renderer/components/skill/SkillManager.tsx` | render dialog (lazy), hold open state |
| 7 locale files | new `skill.*` keys |

## Data / IPC impact

No new IPC channels, no schema change, no persistence change. The dialog is
pure renderer orchestration over existing store actions and the existing
`window.api.skill.onPackageOperationProgress` subscription filtered by the
active per-item `requestId`.

## Key decisions

1. **Sequential per-item updates in the renderer loop** (not a new
   main-process batch IPC): matches SkillBatchDeployDialog /
   useCreateSkillBatchImport precedent, reuses per-item progress and error
   isolation for free, avoids a new IPC contract.
2. **requestId per item**: generated in `batchUpdateSelectedSkills` and
   forwarded through `updateInstalledSkillFromSource` options; the dialog
   tracks the currently in-flight requestId and subscribes to package
   operation progress for the live phase label.
3. **Conflict rows gated by an "overwrite local changes" checkbox** instead
   of deep-integrating the safety-review queue: keeps the review authority
   in the existing single-skill flow; batch results mark
   `safety-review-required` as "needs individual confirmation".
4. **Cancel semantics**: cancel/execute guard `updateInFlightRef` like the
   deploy dialog; the loop checks a cancelled flag between items only.
5. **Result classification**: map `RegistrySkillUpdateResult.status`
   directly; thrown errors become `failed` with the error message as
   `reason`; `null` results (no resolvable source) become `failed` with a
   no-source reason.

## Tests

- Store unit tests: result mapping (updated / up-to-date / conflict /
  local-modified / safety-review-required / thrown→failed / null→failed),
  onProgress sequence, options passthrough (overwriteLocalChanges,
  requestId forwarded), backward-compatible return shape.
- Component tests: row building from `skillUpdateStatuses` (selectable vs
  needs-confirmation), select-all/toggle, confirm disabled state, overwrite
  gating, progress bar/label rendering, per-row status transitions, result
  panel + toast calls, empty state.
- Wiring tests: header button visibility by count, auto-open callback,
  batch bar reroute.

## Tradeoffs

- Sequential updates are slower than a bounded-concurrency batch, but
  per-item progress is honest and the main-process clone cache (from
  `skill-source-update-clone-reuse`) mitigates repeat clones.
- Auto-open after bulk check is an assumption (user was not reachable);
  it is a single conditional call easy to remove.
