# Tasks — Cherry Studio WAL database candidate fall-through

- [x] T1 Write red tests in `cherry-studio-skill-platform.test.ts`:
  WAL-legacy fall-through to modern `agents.db`, modern-beats-legacy
  selection, unsupported-table fall-through, all-candidates-unusable error
  with per-candidate reasons, probe-throws graceful status.
- [x] T2 Confirm the new tests fail against the current implementation.
- [x] T3 Implement two-phase candidate selection with per-candidate failure
  recording in `cherry-studio-skill-platform.ts`.
- [x] T4 Confirm all new and existing tests in the file pass.
- [x] T5 Run `skill-installer-platform` tests and the broader skill platform
  unit suites; fix any fallout.
- [x] T6 Run lint on touched files.
- [x] T7 Record verification evidence in `implementation.md`, run
  `spec:index`, and sync the boundary note into stable knowledge if the
  analysis pass requires it.
