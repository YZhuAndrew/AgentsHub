# Design — Cherry Studio WAL database candidate fall-through

## Affected modules

- `apps/desktop/src/main/services/cherry-studio-skill-platform.ts` — only
  `openCherryStudioDb` / `requireCherryStudioDb` change; all public functions
  (`installCherryStudioSkill`, `uninstallCherryStudioSkill`,
  `uninstallCherryStudioPlatformSkill`, `getCherryStudioPlatformSkillMetadata`,
  `getCherryStudioSkillStatus`) keep their signatures and contracts.
- `apps/desktop/tests/unit/main/cherry-studio-skill-platform.test.ts` — new
  scenarios plus one updated expectation (probe-throws case now degrades to
  "not installed" instead of propagating).

## Approach

Split candidate evaluation into two phases to keep handle ownership simple:

1. **Classify** each existing candidate in configured order:
   open → probe `sqlite_master` for `skills` (modern) / `agent_global_skill`
   (legacy) → close. Any open/probe error or unsupported schema is recorded as
   `{ path, reason }` and evaluation continues. The scan short-circuits on the
   first modern candidate; otherwise it remembers the first legacy candidate
   and keeps scanning.
2. **Open the winner** once. A file vanishing between phases propagates its
   error, matching today's behavior for racing filesystems.

`openCherryStudioDb` keeps returning `CherryStudioDbHandle | null`;
`requireCherryStudioDb` appends the recorded reasons to its
"database not found" error so install failures point at the actual cause
(e.g. `unable to open database file` for WAL candidates).

Selection by schema generation (modern over legacy) replaces selection by path
priority alone. The path order stays untouched and still decides within one
schema generation, which keeps the original boundary — never write to a
registry generation the running Cherry Studio no longer reads.

## Data / contract impact

- No schema, IPC, preload, or shared-type changes.
- No new persistent state; `-wal` / `-shm` side files of Cherry Studio's own
  databases are never created or deleted by AgentsHub because candidates in
  WAL mode fail closed before any write.

## Test plan

Red-first scenarios in `cherry-studio-skill-platform.test.ts`, using a header
byte patch (offsets 18–19 → `0x02`) to put a fixture database into WAL mode
deterministically without a native SQLite dependency:

1. WAL legacy main database + modern `Data/agents.db` → install lands in
   `agents.db`, WAL file untouched (verified by clearing the flag and reading
   the row count), symlink created, status true.
2. Openable legacy registry + later modern candidate → modern wins, legacy
   stays empty.
3. Candidate with no supported table is skipped in favor of a later modern
   candidate.
4. Only WAL candidate present → install rejects with per-candidate reasons.
5. Probe-throws case → status resolves `false`, handle closed exactly once
   (updated existing test).

Verification commands: targeted vitest file, then the desktop unit suite for
`skill-installer-platform` and related skill platform tests, then lint.

## Tradeoffs

- Status queries reopen the winning candidate a second time (classify, then
  open). Cost is one extra local-file open per query; batch status surfaces
  already cache activation state separately.
- If a future Cherry Studio release ships a non-WAL main database with legacy
  tables alongside a modern `agents.db`, the modern registry still wins, which
  is the desired behavior for upgraded installs.
