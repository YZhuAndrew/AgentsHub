# Tasks

## T-1 Store contract

- [x] T-101 Failing store tests for `batchUpdateSelectedSkills` options +
      itemResults + onProgress (result mapping, passthrough, compat shape).
- [x] T-102 Failing store test for `checkAllSkillUpdates(onProgress)`.
- [x] T-103 Implement store extensions + slice type updates; tests green.

## T-2 Dialog component

- [x] T-201 Failing component tests: list building, multi-select, overwrite
      gating, empty state.
- [x] T-202 Failing component tests: updating phase (progress values,
      phase label, per-row status), result phase (failure panel, toasts,
      auto-close rule).
- [x] T-203 Implement `SkillBatchUpdateDialog.tsx`; tests green.

## T-3 Wiring

- [x] T-301 Header "updates available (N)" button + visibility test.
- [x] T-302 Auto-open after bulk check with updates + callback test.
- [x] T-303 Batch bar update routes through dialog (preselect) + test.
- [x] T-304 Render dialog in SkillManager with lazy import.

## T-4 i18n

- [x] T-401 Add all new keys to en/zh/zh-TW/ja/fr/de/es.

## T-5 Verification

- [x] T-501 Full desktop suite green (`cd apps/desktop && pnpm test -- --run`;
      688 files / 6160 tests).
- [x] T-502 Lint + typecheck green.
- [x] T-503 File-size gate: this change adds no violation; `SkillManager.tsx`
      refactored to 1480 lines (was 1496 at HEAD). Three pre-existing
      violations from unrelated in-flight work remain on record.
- [x] T-504 Coverage review of new branches: covered (see implementation.md).

## T-6 Records

- [x] T-601 Update implementation.md with shipped state + verification.
- [x] T-602 `pnpm spec:index` regenerate change index.
