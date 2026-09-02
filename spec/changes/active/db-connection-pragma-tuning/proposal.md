# Proposal — SQLite connection pragma tuning

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-DBTUNE-001` (see `specs/db/spec.md`)

## Why

The desktop SQLite connection applies only `busy_timeout` and
`foreign_keys = ON`. Every query pays default SQLite costs that the
node-sqlite3-wasm driver amplifies because it runs synchronously on the
main process event loop:

- Default page cache (~2 MB) thrashes on large libraries, re-reading hot
  pages (skill/prompt lists, settings, FTS) from the OS on every scan.
- Default `temp_store` materializes sorting and FTS scratch data in
  temporary files instead of memory.

Project decisions that bound this change (from `runtime-perf-optimizations`):
WAL is unavailable in the WASM VFS, and `synchronous = NORMAL` was rejected
because the rollback-journal power-loss window is unacceptable — write
durability stays at the default FULL.

## Scope

- In scope: `PRAGMA cache_size = -65536` (64 MB page-cache ceiling, grows
  on demand) and `PRAGMA temp_store = MEMORY` on the main desktop
  connection opened by `initDatabase`.
- Out of scope: journal mode / synchronous changes (rejected project
  decisions), statement caching (needs VFS lock evaluation, separate
  change), probe/staged read-only connections (short-lived, no benefit).

## Risks

- Higher resident memory when queries touch many pages; the cache is
  allocated on demand and bounded at 64 MB, so small libraries are
  unaffected.

## Rollback Thinking

Remove the two pragma calls; no schema, data, or format impact.
