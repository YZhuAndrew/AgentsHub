# Tasks — Cherry Studio copy-only skill install

- [x] T1 Update `cherry-studio-skill-platform.test.ts`: drop symlink-mode
  tests, add upgrade-from-symlink test.
- [x] T2 Add installer-level fallback test in
  `skill-installer-platform.test.ts` (red).
- [x] T3 Remove symlink mode from the Cherry Studio adapter.
- [x] T4 Make `installSkillMdSymlink` report the copy fallback for Cherry
  Studio.
- [x] T5 Targeted suites, lint, typecheck green; broader suite.
- [x] T6 Rebuild the local app package and reinstall for user testing.
- [x] T7 Record verification in `implementation.md`, run `spec:index`.
