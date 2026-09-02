# Implementation — Startup first-paint overlap

## Shipped

- `apps/desktop/src/renderer/i18n/index.ts`: exported
  `resolveInitialResources(normalized, load)` — English and target locale
  load via `Promise.all`; target rejection logs
  `Failed to load initial language resources:` and degrades to English.
  Exported `SupportedLocale` / `LocaleMessages` types for tests.
- `apps/desktop/src/renderer/main.tsx`: app chunk import starts at module
  evaluation; static placeholder paints on the first render; full tree
  (providers + Suspense + lazy App) mounts once
  `[i18nReady, e2eBackupReady, appModulePromise]` settle. Placeholder
  frame intentionally excludes translation-dependent providers.
- `apps/desktop/src/main/index.ts`: `reconcileManagedSkillSymlinksOnStartup`
  and `applyStoredNetworkProxySettings` moved behind `createWindow()` /
  `startup:window_ready`; `registerDatabaseBoundIpc` and all menu/IPC
  registration remain pre-window; new
  `startup:deferred_hygiene_complete` startup log event. Deferred block
  executes before the packaged-smoke early return so every boot path runs
  it.

## Verification

- `apps/desktop/tests/unit/services/i18n-init.test.ts`: 7/7 (4 existing +
  3 new — parallel start gated deterministically, English-only loads one
  bundle, target rejection falls back with the same error signature).
  New tests were confirmed red against the serial implementation before
  the change landed.
- `apps/desktop/tests/unit/main/electron-dev-lifecycle.test.ts`: 3/3
  (existing source assertions + new boot-order assertion). The order test
  was confirmed red by stashing the `index.ts` change.
- Renderer/main smoke: desktop typecheck + eslint clean; canonical
  startup suites (`canonical-storage-self-heal`, `self-heal`,
  `startup`, `recovery`, `database-startup-integrity`,
  `canonical-reconcile-memo`, `upgrade-backup-startup`,
  `settings-startup`) green; full desktop suite result recorded in the
  session verification note.

## Notes

- Moving window creation ahead of canonical reconcile / `initDatabase`
  remains blocked on geometry restore requiring the database and on the
  clients-closed/VFS locking constraints; see
  `startup-catalog-fingerprint-fast-path/implementation.md` follow-ups.
