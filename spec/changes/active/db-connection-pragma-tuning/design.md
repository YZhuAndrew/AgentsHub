# Design — SQLite connection pragma tuning

`packages/db/src/init.ts` sets `cache_size = -65536` and
`temp_store = MEMORY` immediately after the existing `foreign_keys = ON`
pragma on the main connection, with a comment recording the durability
decision boundary (no WAL, no synchronous change). Both pragmas are
set-form (no result parsing), execute once per process open, and carry no
ordering constraints relative to migrations.

## Test plan

`apps/desktop/tests/unit/main/database-pragma-tuning.test.ts` (real
`initDatabase` + `DatabaseAdapter.prototype.pragma` spy):

- Get-form reads confirm `cache_size = -65536`, `temp_store = 2`, and the
  untouched durability defaults (`synchronous = 2`, `journal_mode =
"delete"`).
- Set-form spy confirms each tuning pragma is issued exactly once per
  open (no repeated application on the cached singleton).
