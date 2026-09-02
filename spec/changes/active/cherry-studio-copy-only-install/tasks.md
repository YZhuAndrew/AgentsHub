# Tasks — Cherry Studio copy-only skill install

- [ ] T1 Update `cherry-studio-skill-platform.test.ts`: drop symlink-mode
  tests, add upgrade-from-symlink test.
- [ ] T2 Add installer-level fallback test in
  `skill-installer-platform.test.ts` (red).
- [ ] T3 Remove symlink mode from the Cherry Studio adapter.
- [ ] T4 Make `installSkillMdSymlink` report the copy fallback for Cherry
  Studio.
- [ ] T5 Targeted suites, lint, typecheck green; broader suite.
- [ ] T6 Rebuild the local app package and reinstall for user testing.
- [ ] T7 Record verification in `implementation.md`, run `spec:index`.
