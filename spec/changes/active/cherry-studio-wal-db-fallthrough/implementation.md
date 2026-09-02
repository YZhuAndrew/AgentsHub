# Implementation — Cherry Studio WAL database candidate fall-through

## What shipped

- `apps/desktop/src/main/services/cherry-studio-skill-platform.ts`
  - New `selectCherryStudioDb` two-phase candidate evaluation: classify each
    existing candidate (open → schema probe → close), record
    `{ path, reason }` failures, never abort the scan on a bad candidate,
    short-circuit on the first modern `skills` registry, otherwise fall back to
    the first legacy `agent_global_skill` registry.
  - `openCherryStudioDb` reopens the selected winner (probe handles are always
    closed during classification; handle ownership toward callers unchanged).
  - `requireCherryStudioDb` appends per-candidate rejection reasons to the
    "Cherry Studio database not found" error.
  - `probeCherryStudioSchema` extracted; removed the throw-on-unsupported-table
    behavior that aborted candidate evaluation.
- `apps/desktop/tests/unit/main/cherry-studio-skill-platform.test.ts`
  - `setSqliteJournalVersion` fixture helper patches SQLite header bytes 18–19
    so a test database reports WAL mode without a native SQLite dependency.
  - New scenarios: WAL legacy main database falls through to modern
    `agents.db` (row lands in `skills`, legacy file untouched, symlink created,
    status true); openable legacy registry loses to a later modern registry;
    unsupported-table candidate is skipped; all-candidates-unusable install
    error carries per-candidate reasons.
  - Updated: probe-throws case now expects graceful "not installed" with the
    handle closed once, instead of a propagated error.

## Deviations from the original design

The path-priority rule recorded in `agent-management-workbench` ("prefer
`Data/cherrystudio.sqlite` before `Data/agent.db` / `Data/agents.db`") assumed
the main database was the live skills registry. Current Cherry Studio releases
moved the live registry to `Data/agents.db` (modern `skills` table) and put the
main database in WAL mode. Selection now decides by schema generation first
(modern beats legacy), keeping the original boundary that a Skill operation
must not update an obsolete database. Candidate path order still decides
within one generation.

## Verification

- `pnpm test -- tests/unit/main/cherry-studio-skill-platform.test.ts --run`:
  red first (5 failing new/updated tests against the old implementation),
  then 22/22 green after the fix.
- `pnpm test -- tests/unit/main/skill-installer-platform.test.ts
  tests/unit/main/agent-session-cherry-studio.test.ts
  tests/unit/services/skill-platform-sync.test.ts --run`: 32/32 green.
- Full desktop unit suite and lint: see tasks.md T5/T6 results.
- `pnpm typecheck`: clean.
- Real-world reproduction (read-only diagnosis on a copy of an affected
  install): `node-sqlite3-wasm` fails with `unable to open database file` on
  the WAL `cherrystudio.sqlite` and opens `agents.db` with the live `skills`
  registry (bundled `find-skills` / `skill-creator` rows).

## Follow-ups

- None blocking. If a future Cherry Studio release ships an openable
  non-WAL main database with legacy tables, the modern registry still wins by
  design; no action needed.
