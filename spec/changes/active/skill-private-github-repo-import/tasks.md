# Tasks

- TEST-001: authenticated clone injection (argv, env, askpass script
  behavior, cleanup on success/failure, no token leakage).
- TEST-002: unauthenticated paths unchanged (no token, non-GitHub host,
  SSH URL; `gitListRemoteBranches` parity).
- TEST-003: copy keys updated in all 7 locales.
- [x] T-001 Write failing TEST-001/TEST-002 as
       `apps/desktop/tests/unit/main/skill-git-clone-auth.test.ts`.
- [x] T-002 Implement `createGithubCloneAuth` + wiring.
- [x] T-003 Update the three copy strings in 7 locale files (TEST-003 via
       locale key assertions).
- [x] T-004 Run new tests, desktop + core suites, lint, typecheck.
- [ ] T-005 Update `implementation.md`, sync stable knowledge, commit,
       rebuild and reinstall the local test app.
