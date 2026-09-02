# Spec Delta — Renderer (error center)

## ADDED Requirements

### FR-ERRLOG-001: Persistent error history with floating entry point

**Requirement:** Every error or warning toast must be recorded into a
persistent error log (surviving reloads) together with its level, message,
optional detail, and timestamp. A floating button fixed at the bottom-
right of the window must show the unread error count and open a panel
listing all recorded errors; opening the panel marks them read; the panel
offers per-entry copy and a clear-all action.

**Scenario: missed toast**

- **WHEN** an error toast auto-dismisses (for example a skills clone
  network failure or an install failure)
- **THEN** the entry remains available in the panel with its message and
  detail, and the floating button shows an unread badge

**Scenario: review and clear**

- **WHEN** the user opens the panel
- **THEN** the unread badge clears, each entry can be copied to the
  clipboard (message plus detail), and clear-all empties the log

**Scenario: persistence**

- **WHEN** the renderer reloads after errors were recorded
- **THEN** previously recorded entries are still listed
