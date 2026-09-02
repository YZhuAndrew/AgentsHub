# Spec Delta — DB (connection pragmas)

## ADDED Requirements

### FR-DBTUNE-001: Main connection memory tuning

**Requirement:** `initDatabase` must configure the main connection with a
bounded on-demand page cache (`cache_size = -65536`) and in-memory temp
storage (`temp_store = MEMORY`) in addition to the existing
`busy_timeout` and `foreign_keys = ON`.

**Scenario: main connection opened**

- **WHEN** `initDatabase` opens or reuses the main database connection
- **THEN** `PRAGMA cache_size` reports -65536 and `PRAGMA temp_store`
  reports 2 (memory)

**Scenario: durability semantics unchanged**

- **WHEN** the tuned connection performs writes
- **THEN** journal mode and synchronous remain at SQLite defaults (rollback
  journal, FULL) per the rejected WAL/`synchronous=NORMAL` decisions

### NFR-DBTUNE-001: Startup cost

The pragmas are set once on the main connection after open; they must not
add integrity scans, file writes, or ordering changes to the startup
sequence.
