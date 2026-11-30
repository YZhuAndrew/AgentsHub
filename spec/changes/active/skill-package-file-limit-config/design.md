# Design: Skill Package Single-File Size Limit Configuration

## Data And Contract

- Storage: existing SQLite `settings` key-value table, new key
  `skillPackageMaxFileMb` (JSON integer, MB). Non-secret, so it persists via
  the normal `SETTINGS_SET` path in both renderer-persistence modes. No schema
  migration.
- Shared contract: `Settings["skillPackageMaxFileMb"]?: number` in
  `packages/shared/types/settings.ts`, plus constants
  `DEFAULT_SKILL_PACKAGE_MAX_FILE_MB = 64`, `MIN_SKILL_PACKAGE_MAX_FILE_MB = 1`,
  `MAX_SKILL_PACKAGE_MAX_FILE_MB = 1024`, and the pure clamp
  `normalizeSkillPackageMaxFileMb(value: unknown): number` (single source of
  truth for bounds; used by renderer store and main-process reader).
- Core runtime knob: `packages/core/src/canonical-skill-library.ts` keeps the
  effective byte limit in module state,
  `setCanonicalSkillMaxPackageFileBytes(bytes)` / `getCanonicalSkillMaxPackageFileBytes()`.
  The setter validates finiteness and a 1 MB floor and throws on programmer
  error; the default constant is
  `DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES = DEFAULT_SKILL_PACKAGE_MAX_FILE_MB * 1MB`.
  Rationale: `publishCanonicalSkill` is reached implicitly through
  `CanonicalSkillDB` mutations, so a parameter would need plumbing through the
  whole DB layer; a configured runtime hook mirrors `configureRuntimePaths`.

## Module Changes

| Module | Change |
| --- | --- |
| `packages/shared/types/settings.ts` | key, constants, clamp, DEFAULT_SETTINGS entry |
| `packages/core/src/canonical-skill-library.ts` | module-state limit, setter/getter, error message with path + size + limit |
| `apps/desktop/src/main/settings/settings-readers.ts` | `getSkillPackageMaxFileMbSetting(db)`, `applySkillPackageSizeLimitSetting(db)` |
| `apps/desktop/src/main/ipc/settings.ipc.ts` | `SETTINGS_SET` side effect re-applies the limit |
| `apps/desktop/src/main/index.ts` | apply on `registerDatabaseBoundIpc` and on db replacement |
| `apps/desktop/src/renderer/stores/settings/settings-types.ts` | state field + `setSkillPackageMaxFileMb` action type |
| `apps/desktop/src/renderer/stores/settings/settings-defaults.ts` | default 64 |
| `apps/desktop/src/renderer/stores/settings/settings-persistence.ts` | normalize in `normalizeSharedSettingsState` and `normalizeMigratedCoreState` |
| `apps/desktop/src/renderer/stores/settings/settings-agent-actions.ts` | action: clamp + `setTouched` + `syncSettingsToMain` |
| `apps/desktop/src/renderer/components/settings/SkillSettings.tsx` | "Package size limit" section with MB numeric input (commit on blur/Enter) |
| `locales/*.json` ×7 | `settings.skillPackageMaxFileMb`, `settings.skillPackageMaxFileMbDesc` |

## Error Message

`Canonical Skill package file "<relativePath>" (<size>) exceeds the single-file
size limit (<limit>)` where size/limit render as MB (one decimal) or KB below
1 MB. English only (backend message); the installer surfaces it verbatim.

## Compatibility And Rollback

- No stored-bundle impact; removing the key falls back to the default.
- Renderer-persistence whitelist (`DESKTOP_RENDERER_PREFERENCE_FIELDS`)
  deliberately unchanged: desktop hydrates the value from main/SQLite.

## Verification

- New core integration test: oversized package rejected with message content;
  at-limit file passes; raised limit lets it publish; setter rejects invalid
  input; default/reset behavior.
- New main test for the settings reader (absent/invalid/clamped/valid) and the
  `SETTINGS_SET` side effect.
- New renderer store test for the action clamp + main sync.
- Full `pnpm test -- --run` green.
