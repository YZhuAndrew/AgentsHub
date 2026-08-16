# Tasks

- TEST-001: guard unit + gitClone timeout integration (fake timers, mocked spawn).
- TEST-002: GitHub CIDR boundaries + DNS hint branches.
- TEST-003: renderer formatter detail + import summary reasons.

- [x] T-001 Failing tests: `createCloneTimeoutGuard` unit behavior (activity
      reset, inactivity fire, overall fire, dispose).
- [x] T-002 Failing tests: `gitClone` timeout integration via mocked `spawn` +
      fake timers (survives active-but-slow clone, aborts on silence, aborts
      at overall cap, kills process).
- [x] T-003 Failing tests: `isOfficialGithubIpv4` CIDR boundaries (in/out per
      range), `resolveGithubCloneDnsHint` (non-github host, IPv6, DNS error,
      DNS timeout, redirected IPv4, official IPv4).
- [x] T-004 Failing tests: `formatSkillPackageOperationError` appends summary
      detail (present / absent); `formatGitHubImportSummary` lists failure
      reasons.
- [x] T-005 Implement `createCloneTimeoutGuard` + rewire `gitClone` in
      `skill-installer-utils.ts` (remove fixed `GIT_CLONE_TIMEOUT_MS`).
- [x] T-006 Implement GitHub CIDR constants + `resolveGithubCloneDnsHint` in
      `skill-installer-remote.ts`; append hint on clone failure paths.
- [x] T-007 Implement renderer detail surfacing + export
      `formatGitHubImportSummary`.
- [x] T-008 Add `skill.packageFailure.withDetail` and
      `skill.githubImportFailureDetail` to all 7 locale files.
- [x] T-009 Run new tests, then full desktop suite (`pnpm test -- --run`) and
      `pnpm lint`; review branch coverage of changed conditions.
- [x] T-010 Update `implementation.md`, sync stable knowledge if needed,
       record follow-up (CIDR list re-sync policy).

## Verification Methods (per AGENTS.md 0.5)

- White-box branch/condition: every guard condition, hint branch, and
  formatter branch exercised (T1–T4, T9).
- Boundary: CIDR first/last/broadcast addresses per range; timeout edges via
  fake timers exactly at and past the deadline.
- Failure/rollback: clone killed via SIGKILL on both timeout kinds; hint
  failures never mask the original error.
- No persistence/IPC contract change → DB/IPC integration suites unaffected
  but still run in the full suite (T9).
