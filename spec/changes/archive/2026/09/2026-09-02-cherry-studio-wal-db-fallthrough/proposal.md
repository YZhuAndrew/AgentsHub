# Proposal — Cherry Studio WAL database candidate fall-through

## Why

Distributing a Skill to Cherry Studio fails on current Cherry Studio installs:

```text
skill:installMdSymlink: Error: Symlink install failed for "huashu-excel" on
Cherry Studio: unable to open database file
```

Diagnosis on a real upgraded install (macOS, Cherry Studio current as of
2026-09):

- `Data/cherrystudio.sqlite` is the app main database, now running in **WAL
  journal mode** (read/write version 2 in the SQLite header) and holding only
  stale legacy `agent_global_skill` rows from a previous schema generation.
- `Data/agents.db` holds the live modern `skills` registry (it contains the
  bundled `find-skills` / `skill-creator` rows that match the folders in
  `Data/Skills/`).
- AgentsHub opens platform databases with `node-sqlite3-wasm`, whose VFS
  cannot service WAL shared-memory access; any query on a WAL database fails
  with `unable to open database file` (SQLITE_CANTOPEN).
- `openCherryStudioDb` probes candidates in a fixed order and **propagates the
  first candidate error**, aborting the loop. The usable `Data/agents.db`
  candidate is never tried, so every install/status operation on such installs
  fails.

A second, latent defect rides on the same code path: the fixed path priority
(`Data/cherrystudio.sqlite` before `Data/agents.db`) was designed when the main
database was the live skills registry. On upgraded installs that file still
opens in some versions while holding obsolete legacy tables, and the current
priority would write skill rows into a database Cherry Studio no longer reads.

## Scope

- `apps/desktop/src/main/services/cherry-studio-skill-platform.ts`:
  candidate selection and failure tolerance for Cherry Studio databases.
- Tests: `apps/desktop/tests/unit/main/cherry-studio-skill-platform.test.ts`.
- No IPC, preload, shared-type, or storage-layout changes outside the Cherry
  Studio platform adapter.

## Expected outcome

- An unopenable candidate database (WAL mode, corruption, permissions) is
  skipped and the next candidate is tried.
- When several candidates are usable, the modern `skills` schema wins over the
  legacy `agent_global_skill` schema, so rows are always written to the
  registry generation Cherry Studio currently reads.
- When no candidate is usable, install fails with an error listing each
  candidate and the reason it was rejected (previously a bare message for one
  path).

## Risks and rollback

- Risk: status queries silently report "not installed" when every candidate is
  rejected; this matches existing behavior for "no database present" and the
  install path now surfaces per-candidate reasons.
- Risk: preferring modern schema changes behavior for hypothetical installs
  that have both an openable legacy registry and a modern registry. For that
  cohort the old behavior wrote to the stale registry; the new behavior writes
  to the live one. No cohort regresses.
- Rollback: revert the single service file and its test file.

## Impacted user flows

- Skill distribution (symlink or copy) to Cherry Studio — currently broken on
  upgraded installs; fixed.
- Skill install-status display for Cherry Studio — currently errors or reports
  false on the same installs; falls back correctly.
- Uninstall from Cherry Studio — same selection logic, same fix.
