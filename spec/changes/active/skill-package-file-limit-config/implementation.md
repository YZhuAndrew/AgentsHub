# Implementation: Skill Package Single-File Size Limit Configuration

## Status

Implemented, verified locally. Not committed (awaits user instruction per repo convention).

## Shipped

- `packages/shared/types/settings.ts`: new `Settings.skillPackageMaxFileMb` key,
  constants `DEFAULT_SKILL_PACKAGE_MAX_FILE_MB = 64` / `MIN … = 1` /
  `MAX … = 1024`, pure clamp `normalizeSkillPackageMaxFileMb`, and the
  `DEFAULT_SETTINGS` entry.
- `packages/core/src/canonical-skill-library.ts`: single-file limit moved from a
  hardcoded 16 MB constant to module state defaulting to 64 MB with
  `set/get/resetCanonicalSkillMaxPackageFileBytes` (setter validates finite
  input and a 1 MB floor). Rejection error now reads
  `Canonical Skill package file "<relativePath>" (<size>) exceeds the single-file size limit (<limit>)`.
- `apps/desktop/src/main/settings/settings-readers.ts`:
  `getSkillPackageMaxFileMbSetting(db)` (clamped read with corrupt-value
  fallback) and `applySkillPackageSizeLimitSetting(db)` (applies bytes to core).
- `apps/desktop/src/main/ipc/settings.ipc.ts`: `SETTINGS_SET` re-applies the
  limit when the key is saved.
- `apps/desktop/src/main/index.ts`: limit applied at `registerDatabaseBoundIpc`,
  on database replacement, and on the data-path reopen path.
- Renderer store: state field, default, normalization in both persist/merge
  normalizers, `setSkillPackageMaxFileMb` action (clamp + `setTouched` +
  `syncSettingsToMain`).
- `SkillSettings.tsx`: new "Skill Package File Size Limit" section
  (`SkillPackageSizeLimitSettings`, exported for tests) — MB numeric input,
  commits on blur/Enter, clamps out-of-range, reverts invalid/empty input.
- i18n: `settings.skillPackageMaxFileMb{,Item,Desc}` added to all 7 locales
  (en/zh/zh-TW/ja/fr/de/es), JSON validated.

## Deviations From Design

- None material. Preload needed no change (generic `settings:set` carries the
  key). The renderer-persistence whitelist was intentionally left untouched.

## Verification

- New tests: core `canonical-skill-package-file-limit.test.ts` (6),
  shared `skill-package-file-limit.test.ts` (3), desktop
  `settings-readers-skill-package-limit.test.ts` (5),
  `settings-skill-package-limit-ipc.test.ts` (2),
  `settings-skill-package-limit.test.ts` (3, store),
  `skill-settings-package-limit.test.tsx` (5, component).
- Full suites green: desktop 6260/6260, core 652/652, shared 68/68.
- `tsc --noEmit` clean for desktop, core, shared. ESLint clean on all touched
  files.
- Coverage: all new/changed branches covered (core setter/size-check/message,
  settings readers, IPC side effect, store action, component interactions).
  Remaining uncovered lines in touched files are pre-existing legacy branches
  owned by other suites (documented here as legacy, not introduced by this
  change).

## Known Notes

- Root `pnpm lint:file-size` currently fails on three files owned by the
  user's in-flight work (`SkillFullDetailPage.tsx` 1504,
  `SkillProjectsView.tsx` 1852, `skill-file-editor.test.tsx` 1664) — none of
  them are touched by this change.
- `canonical-plugin-library.ts` keeps its own 5 MB guard (out of scope; noted
  as a follow-up candidate to reuse the same configurable pattern).
- CLI (`apps/cli`) and web share the core default of 64 MB; they do not expose
  the desktop setting.
