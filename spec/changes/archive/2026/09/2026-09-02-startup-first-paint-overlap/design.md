# Design — Startup first-paint overlap

## Renderer

- `resolveInitialResources(normalized, load)` (exported from
  `src/renderer/i18n/index.ts`) resolves both bundles via `Promise.all`;
  the target load has an individual `.catch` so a failure degrades to
  English exactly as before (same `console.error` message asserted by the
  existing fallback test). `loadInitialResources` is a thin wrapper that
  injects the real `loadLocale`.
- `src/renderer/main.tsx` evaluates `import("./App")` at module scope and
  feeds the already-started promise to `React.lazy`; the first
  `root.render` contains only a static placeholder div (no providers, no
  hooks), because `RendererErrorBoundary` and `ToastProvider` call
  `useTranslation` and must not mount before i18n init. The full tree
  renders from `Promise.all([i18nReady, e2eBackupReady, appModulePromise])`.

## Main process

- Window creation must stay after `initDatabase()`: the
  `ready-to-show` handler reads minimize-on-launch / tray settings and
  `resolveInitialBounds` restores geometry from the database, and opening
  any database handle before `ensureCanonicalStorageAuthorityOnStartup`
  finishes would collide with its clients-closed assertion and the WASM
  VFS locking model.
- Therefore the overlap is taken on the tail only: symlink reconciliation
  and proxy application move behind `createWindow()`. All IPC groups
  (module-scope handlers plus `registerDatabaseBoundIpc`) register before
  the window, so early renderer invocations cannot hit unregistered
  channels. The deferred block runs in every boot path (including the
  packaged startup smoke path, before its early return) and ends with a
  `startup:deferred_hygiene_complete` log event for field diagnosis.

## Test plan

- `i18n-init.test.ts`: deterministic parallelism test — the English
  loader's completion is gated on the target loader having started, which
  deadlocks (timeout) under a serial implementation; plus English-only and
  target-rejection cases through the exported resolver.
- `electron-dev-lifecycle.test.ts`: source-order regression test pinning
  `registerDatabaseBoundIpc` < `startup:window_ready` < deferred hygiene
  calls, verified red against the pre-change file before landing.
- The entry file `main.tsx` itself has no unit-test harness (side effects
  at module evaluation; existing coverage is via the lifecycle test's
  source assertions, which still pass: `<RendererErrorBoundary>` /
  `<ToastProvider>` remain in the mounted tree).
