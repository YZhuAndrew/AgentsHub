# Implementation — Error center log widget

## Shipped

- `stores/error-log.store.ts` (new): persisted (localStorage
  `prompthub-error-log`) error history — `entries` (newest first) +
  `unreadCount`; `addError` truncates text to 2000 chars and caps at 100
  entries; `markAllRead` / `clear`; `resetErrorLogStore` for tests.
- `components/ui/Toast.tsx`: `showToast` gained an optional 4th
  `options: { detail? }` parameter; `error`/`warning` toasts are recorded
  into the store via module-level `getState` (no provider re-render).
  Toast rendering/durations/system notifications unchanged; signature is
  backward compatible.
- `components/ui/ErrorLogWidget.tsx` (new): floating bottom-right button
  (`z-[9990]`, below the toast container) with unread badge ("9+" cap);
  panel lists entries with time, level icon, message, optional monospace
  detail, per-entry copy (message + detail), and clear-all; opening the
  panel marks entries read.
- `App.tsx`: `<ErrorLogWidget />` mounted at the root next to
  `AppWorkspaceShell`, visible in every view.
- Skills detail plumbing (user-named paths): SkillManager tag-update
  failure + dropped-import failure, `useSkillSourceUpdate.showError`
  (source update / clone failures), SkillStoreDetail install failures
  (initial + confirm + safety-review paths) now pass the underlying error
  message as `detail`.
- i18n: `errorLog.title/empty/clear/copy/copied` added to all 7 locales
  (order-preserving append).

## Verification

- New tests (red first):
  - `tests/unit/stores/error-log-store.test.ts` (6): record levels,
    newest-first, truncation, 100-entry cap dropping oldest, unread
    accounting, markAllRead/clear.
  - `tests/unit/components/error-log-widget.test.tsx` (4): error toasts
    recorded with detail while successes are not; badge shows unread and
    clears on open; panel lists message + detail; clipboard copy; clear.
- Regression: toast-related and skill-manager suites green (22 tests in
  targeted run); desktop typecheck + eslint clean; prettier applied;
  full desktop suite result recorded in the session verification note.

## Notes

- The floating button shares the bottom-right corner with the toast
  container; toasts render above it for their 3 s lifetime (accepted,
  documented in the proposal).
- `showToast` callers mocked via `vi.mock` in existing tests are
  unaffected by the added optional parameter.
