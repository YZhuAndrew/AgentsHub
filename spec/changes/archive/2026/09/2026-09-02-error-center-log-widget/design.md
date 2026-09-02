# Design — Error center log widget

## Store (`stores/error-log.store.ts`)

Zustand + `persist` (localStorage key `prompthub-error-log`, partialize
`entries` + `unreadCount`), following the `ui.store` pattern.

- `ErrorLogEntry { id, level: "error" | "warning", message, detail?,
timestamp }`.
- `addError({ level, message, detail })`: truncates message/detail to
  2000 chars, prepends, caps at 100 entries, increments `unreadCount`.
- `markAllRead()`, `clear()`.
- Pure helpers exported for tests: `truncateErrorText`, and the caps as
  constants.

## Toast integration

`showToast(message, type, sendSystemNotification?, options?: { detail? })`
— when `type` is `error`/`warning`, calls
`useErrorLogStore.getState().addError(...)` (module-level getState, not a
hook subscription, so ToastProvider does not re-render on log writes).
Toast visuals, durations, and system notifications are unchanged.

## Widget (`components/ui/ErrorLogWidget.tsx`)

- Fixed `bottom-6 right-6`, `z-[9990]` (toast container z-[99999] renders
  above for its 3 s lifetime — accepted overlap).
- Unread badge shows `unreadCount` (capped display "9+").
- Panel: fixed above the button, 24rem wide, max 60vh scrolling list;
  each entry shows time (locale HH:mm), level-colored icon, message,
  optional detail in smaller muted text, copy button
  (`navigator.clipboard.writeText(detail ? message + "\n" + detail :
message)` with a transient "copied" state).
- Opening the panel calls `markAllRead()`; clear-all button at the
  bottom.
- Mounted in `App.tsx` root next to `AppWorkspaceShell`, so it renders in
  every view.

## Skills detail plumbing (user-named paths)

`showToast(..., { detail: errorMessage })` at: SkillManager update
failure, import/install failure toasts, and batch-deploy failure
summaries in the skill flows that the user named (clone network errors
surface through these same import/update paths).

## Test plan

- `tests/unit/stores/error-log-store.test.ts`: add/truncate/cap/unread/
  markAllRead/clear/persist round-trip (red first).
- `tests/unit/components/error-log-widget.test.tsx`: toast error writes
  to the store while success does not; badge count; open marks read;
  copy writes clipboard; clear empties (red first).
- Existing Toast tests stay green (signature is backward compatible).
