# Proposal — Startup first-paint overlap (i18n, app chunk, boot tail)

## Phase And Status

- Phase: implement
- Status: implemented (verification recorded in implementation.md)
- Primary requirements: `FR-BOOT-002`, `FR-BOOT-003` (see
  `specs/desktop/spec.md`)

## Why

Three serialized waterfalls delayed the first usable frame:

1. The renderer awaited the English locale bundle and then, serially, the
   user's saved locale before rendering anything.
2. `React.lazy(() => import("./App"))` only started fetching the app chunk
   when the app first rendered — i.e. after the locale gate had already
   settled — adding a full chunk load to the critical path.
3. In the main process, the window was created only after every remaining
   startup step, so the renderer's boot could not overlap the
   post-database startup tail (managed skill symlink reconciliation,
   stored network proxy application).

## Scope

- In scope:
  - `src/renderer/i18n/index.ts`: `resolveInitialResources` loads the
    English bundle and the target locale in parallel with the same
    fallback-to-English semantics; exported for tests.
  - `src/renderer/main.tsx`: the app chunk import starts at module
    evaluation; a themed, translation-free placeholder paints immediately;
    the full provider tree swaps in once locales, the e2e backup shim, and
    the app chunk are all ready.
  - `src/main/index.ts`: `reconcileManagedSkillSymlinksOnStartup` and
    `applyStoredNetworkProxySettings` run after `createWindow()` so the
    renderer boots in parallel; all renderer-facing IPC (including
    database-bound groups) still registers before the window exists.
- Out of scope:
  - Creating the window before canonical reconcile / `initDatabase`
    (blocked on geometry restore needing the database and on lease
    conflicts; recorded as a follow-up in
    `startup-catalog-fingerprint-fast-path`).

## Risks

- The placeholder frame renders outside `RendererErrorBoundary` and
  `ToastProvider` because both call `useTranslation` before i18n init; the
  placeholder is a static div, so no user-facing text can appear
  untranslated.
- Renderer IPC arriving before the deferred hygiene steps finish sees
  pre-reconciliation skill platform state for at most the first moments;
  handlers recompute state from disk per call.

## Rollback Thinking

Revert the three files; no persisted data, IPC contract, or schema changes.
