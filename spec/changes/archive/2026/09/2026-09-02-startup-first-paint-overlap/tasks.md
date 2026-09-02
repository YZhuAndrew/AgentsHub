# Tasks — Startup first-paint overlap

- [x] i18n: parallel `resolveInitialResources` with per-target failure
      fallback, exported for tests
- [x] Renderer entry: eager app-chunk import, immediate themed
      placeholder, combined readiness gate
- [x] Main: defer symlink reconciliation + proxy application behind
      `createWindow()`; IPC registration stays pre-window; add
      `startup:deferred_hygiene_complete` log event
- [x] Tests: i18n parallelism/fallback/English-only resolver tests
      (red-first), boot-order regression test (red-first via targeted
      stash)
- [x] Suites: i18n, lifecycle, canonical startup tests green; desktop
      typecheck/eslint clean; Prettier applied
- [x] Docs: implementation.md with verification record
