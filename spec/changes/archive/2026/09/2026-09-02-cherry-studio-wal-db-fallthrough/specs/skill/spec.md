# Spec Delta — Skill platform distribution (Cherry Studio)

## Domain

`specs/skill/spec.md`

## MODIFIED Requirements

### Requirement: Cherry Studio database candidate selection

`FR-CHERRY-DB-001` (modified)

When a Cherry Studio Skill operation needs the skills registry database, the
main process SHALL evaluate every configured candidate path that exists on
disk and SHALL apply these rules:

- A candidate that fails to open or whose schema probe fails SHALL be skipped
  and MUST NOT abort evaluation of later candidates.
- A candidate without a supported skills table (neither `skills` nor
  `agent_global_skill`) SHALL be skipped.
- When at least one candidate exposes the modern `skills` table, the first
  such candidate in the configured order SHALL be selected.
- Otherwise the first candidate exposing the legacy `agent_global_skill` table
  SHALL be selected.
- When no candidate qualifies, install and uninstall operations SHALL fail
  with an error that lists every existing candidate path and the reason it was
  rejected; status operations SHALL report the Skill as not installed.

Rationale: current Cherry Studio releases keep the app main database
(`Data/cherrystudio.sqlite`) in WAL journal mode, which the bundled
`node-sqlite3-wasm` engine cannot open, and moved the live skills registry to
`Data/agents.db` (modern `skills` schema). Selecting by schema generation
preserves the existing boundary that a Skill operation must not update an
obsolete database while the running application reads another.

#### Scenario: WAL main database does not block the modern registry

- Given Cherry Studio data with a WAL-mode `Data/cherrystudio.sqlite` that
  contains legacy tables and a `Data/agents.db` with the modern `skills` table
- When a Skill is installed to Cherry Studio via symlink
- Then the skill folder link is created under `Data/Skills` and the registry
  row is written to the `skills` table in `Data/agents.db`
- And the WAL database file is left unmodified

#### Scenario: openable legacy registry loses to a modern registry

- Given an openable legacy `agent_global_skill` registry and a later
  candidate with the modern `skills` table
- When a Skill is installed to Cherry Studio
- Then the row is written to the modern `skills` table and the legacy registry
  stays empty for that skill

#### Scenario: every candidate unusable fails with per-candidate reasons

- Given only a WAL-mode `Data/cherrystudio.sqlite` exists and no other
  candidate is present
- When a Skill install to Cherry Studio is requested
- Then the operation rejects with a `Cherry Studio database not found` error
  that includes the WAL candidate path and its `unable to open database file`
  reason

#### Scenario: status query tolerates an unusable candidate

- Given a candidate database whose schema probe throws
- When the Cherry Studio install status of a Skill is queried
- Then the probe error is not propagated, the database handle is closed, and
  the status resolves to not installed when no other candidate qualifies

## Non-goals

- Enabling WAL support in the bundled SQLite engine.
- Writing to or migrating Cherry Studio's main database.
- Changing candidate path order or adding new candidate paths.
