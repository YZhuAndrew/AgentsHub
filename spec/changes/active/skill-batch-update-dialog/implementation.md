# Implementation

## Status

Implemented and verified (2026-09-06). Pending commit / archive per release flow.

## Shipped

- Follow-up round 2 (2026-09-06, user-reported): batch update check showed
  only a static "Checking…" state. `checkAllSkillUpdates(onProgress)` now
  drives a `checkProgress` state in `useSkillManagerBulkActions`, surfaced
  as "Checking X/N…" on the header button (new i18n key
  `skill.checkingAllUpdatesProgress` in 7 locales).
- Follow-up round 3 (2026-09-06, user-reported version display divergence
  across list / version history / update dialog), root causes fixed:
  1. The check's target version came from the registry listing (or the
     `source` sentinel for git-sourced skills) instead of the actual remote
     package. `resolveRegistrySkillRemoteState` now parses the fetched
     SKILL.md frontmatter and merges its version into the check's
     `registrySkill`, so the dialog's promised target equals the version
     the update writes and the list shows afterwards (cloud release labels
     keep precedence over frontmatter).
  2. `refreshRegistrySkillBaselineIfNeeded` persisted the `source`
     sentinel into `installed_version` on up-to-date refresh; it now
     preserves the existing `installed_version` (`SOURCE_VERSION_SENTINEL`
     exported from `skill-source-update-workflow.ts`).
  3. The dialog renders a single version when no real target version
     exists and never renders the `source` sentinel (no more
     "v1.0.0 → v?" / "vsource" rows).
  Tests: frontmatter-version precedence, sentinel write guard, dialog
  version rendering (3 new); full suite 6166 green.
- Follow-up fix (2026-09-06, user-reported from local test package): the
  "updates available (N)" header button kept showing stale counts after a
  successful update because `skillUpdateStatuses` (the bulk-check record)
  was never reconciled. `updateRegistrySkill` and
  `updateInstalledSkillFromSource` now drop the skill's recorded status when
  the result is `updated` or `up-to-date` (`dropAppliedSkillUpdateStatus`),
  so the button count, card badges, and dialog rows all reflect completed
  updates immediately. Non-success results (conflict, safety review, thrown
  errors) keep the record. Covered by three new tests in
  `skill-store-source-check-reuse.test.ts` (drop on updated, drop on
  up-to-date, keep on failure); full suite 6163 green.
- Store (`apps/desktop/src/renderer/stores/skill/skill-registry-actions.ts`,
  `skill-store-types.ts`):
  - `batchUpdateSelectedSkills(skillIds, options?)` now accepts
    `overwriteLocalChanges` and an `onProgress` payload
    `{index,total,skillId,skillName,requestId}`, generates a per-item
    `requestId` (correlates `skill:packageOperation:progress` events), and
    returns `itemResults` with per-skill status + failure reason while
    keeping the legacy `succeeded`/`failed` arrays.
  - `checkAllSkillUpdates(onProgress?)` reports `(done,total)` after each
    per-skill check.
- New dialog `SkillBatchUpdateDialog.tsx`: three phases (list → updating →
  result). Lists `update-available`/`conflict`/`local-modified` rows with
  version transitions, multi-select with select-all, "overwrite local
  changes" gating for conflict rows, live per-item phase label via
  `useSourceUpdateProgress` (requestId-filtered), per-row run status icons,
  result panel with reasons, layered toasts, auto-close only when every
  item succeeded.
- Wiring: `useSkillManagerBulkActions` owns dialog state, the listable
  count, `openUpdatesDialog`/`openUpdatesDialogForSelection`, and auto-opens
  after a bulk check with updates. `SkillManagerLibraryHeader` shows a
  persistent "updates available (N)" button (my-skills view, N>0). The batch
  bar "Update Selected" opens the dialog preselecting selected skills with a
  known update status. `SkillManager` renders the dialog via
  `LazySkillBatchUpdateDialog` (Suspense).
- i18n: 18 new `skill.*` keys in all 7 locales (en/zh/zh-TW/ja/fr/de/es);
  reused existing `skill.overwriteLocalChanges`, `skill.selectAll`,
  `skill.deselectAll`, `skill.updateFailed`, `common.*`.
- Size-gate refactor: extracted the plugin child-skill deploy request
  (`usePluginChildSkillDeploy.ts`) and the batch-update orchestration into
  `useSkillManagerBulkActions`, bringing `SkillManager.tsx` to 1480 lines
  (below both the 1500 preferred limit and its HEAD size of 1496).

## Verification

- `apps/desktop` full Vitest suite: 688 files / 6160 tests, 0 failures
  (run twice: after feature and after the size-gate refactor).
- New tests: `tests/unit/stores/skill-store-batch-update.test.ts` (5),
  `tests/unit/components/skill-batch-update-dialog.test.tsx` (9),
  `tests/unit/components/skill-batch-update-wiring.test.tsx` (7).
- `pnpm typecheck` and `pnpm lint` clean.
- File-size gate: remaining violations (`SkillFullDetailPage.tsx` 1504,
  `SkillProjectsView.tsx` 1852, `skill-file-editor.test.tsx` 1664) are
  pre-existing from unrelated in-flight work; this change adds none.

## Deviations From Design

- `checkAllSkillUpdates` auto-open uses the hook-owned dialog state instead
  of an `onOpenBatchUpdate` callback prop (refactor for the size gate);
  behavior identical.
- No mid-run cancel control: close/confirm are disabled while a batch item
  is in flight, matching the SkillBatchDeployDialog precedent (the design's
  "cancel between items" idea was dropped to avoid new abort plumbing).
- The run-status type covers every `RegistrySkillUpdateResult` status (e.g.
  `linked-local-blocked`, `source-unavailable`) mapped to
  needs-confirmation/failed buckets, slightly broader than the spec's
  enumerated list.

## Coverage Notes

New branches in `skill-registry-actions.ts` (options handling, status
mapping, requestId generation) are covered by
`skill-store-batch-update.test.ts`. Dialog branches (list/empty/select/
gating/progress/result/toast/auto-close) are covered by the component
tests. No uncovered new branch remains.
