# Proposal — Error center (persistent error log widget)

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-ERRLOG-001` (see `specs/renderer/spec.md`)

## Why

Error toasts auto-dismiss after 3 seconds and leave no trace, so users who
miss the flash (or see several in a row during batch operations) have no
way to learn afterwards what failed — the user-reported case was skills
clone/network and install failures disappearing before they could be
read. Some paths also log the underlying error only to the console,
showing a generic localized label instead.

## Scope

- In scope:
  - `error-log.store`: persisted (localStorage) error history — level
    (error/warning), message, optional detail, timestamp; capped at 100
    entries with 2000-char message truncation; unread counter; mark-all-
    read; clear.
  - `ToastProvider`: every `error`/`warning` toast is recorded into the
    store (toast rendering, durations, and system notifications
    unchanged); `showToast` gains an optional `detail` for the underlying
    error text.
  - `ErrorLogWidget`: fixed bottom-right floating button with an unread
    badge; click opens a panel listing all entries (time, level, message,
    detail, per-entry copy, clear-all); opening marks entries read.
  - Skills paths the user named (clone/import failure, install failure,
    update failure) pass the underlying error message as `detail`.
  - i18n keys in all 7 locales.
- Out of scope: main-process error collection (renderer-visible errors
  already flow through toasts/rejections); redesigning toast behavior;
  back-filling `detail` on every non-skill call site (follow-ups can
  adopt it incrementally).

## Risks

- The floating button shares the bottom-right corner with the toast
  container; toasts render above it (higher z-index) for their 3-second
  lifetime, which temporarily obscures the button. Accepted; the panel
  and history remain available.
- localStorage growth is bounded by the entry/message caps.

## Rollback Thinking

Remove the widget mount and the store hook in `showToast`; the store and
component carry no data contract beyond their own localStorage key, which
is safe to leave or delete.
