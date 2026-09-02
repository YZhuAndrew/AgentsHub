# Implementation — SQLite connection pragma tuning

## Shipped

`packages/db/src/init.ts`: after `foreign_keys = ON`, the main connection
sets `PRAGMA cache_size = -65536` (64 MB on-demand page-cache ceiling) and
`PRAGMA temp_store = MEMORY`, with a comment pinning the durability
decision boundary (WAL unavailable in the WASM VFS; `synchronous=NORMAL`
rejected for its rollback-journal power-loss window).

## Verification

- `apps/desktop/tests/unit/main/database-pragma-tuning.test.ts` (red
  first: defaults were `cache_size = -2000`, no temp_store pragma):
  - get-form asserts -65536 / 2 (memory) and untouched durability
    defaults (`synchronous = 2`, `journal_mode = "delete"`);
  - spy asserts each tuning pragma is issued exactly once per open
    (singleton connection not re-tuned).
- `database-startup-integrity.test.ts` (quick_check budget) remains
  green; desktop typecheck + eslint clean; prettier applied.
- Full desktop suite result recorded in the session verification note.
