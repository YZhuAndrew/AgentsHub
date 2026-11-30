# Tasks: Skill Package Single-File Size Limit Configuration

## Core

- [x] T-001 Failing test: oversized single file rejected with path + size + limit in message; at-limit file passes (core integration via `CanonicalSkillDB`).
- [x] T-002 Failing test: runtime limit setter/getter/default/reset, invalid input rejected, raised limit lets an oversized package publish.
- [x] T-003 Implement module-state limit (default 64 MB) + setter/getter + error message in `canonical-skill-library.ts`.

## Shared Contract

- [x] T-004 Add `skillPackageMaxFileMb`, constants, `normalizeSkillPackageMaxFileMb`, `DEFAULT_SETTINGS` entry.

## Desktop Main

- [x] T-005 Settings reader + applier in `settings-readers.ts` with unit tests (absent / invalid JSON / out-of-range / valid).
- [x] T-006 `SETTINGS_SET` side effect + startup/db-swap application in `main/index.ts`, with tests.

## Renderer

- [x] T-007 Store state/defaults/normalization/action with store test (clamp + main sync).
- [x] T-008 Skill Settings section UI (MB numeric input, commit on blur/Enter).
- [x] T-009 i18n keys in en/zh/zh-TW/ja/fr/de/es.

## Verification

- [x] T-010 Targeted new tests green; full `pnpm test -- --run` green; lint clean on touched files.
