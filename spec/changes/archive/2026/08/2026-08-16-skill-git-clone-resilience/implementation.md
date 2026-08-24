# Implementation

## Status

Implemented and verified.

## What Shipped

### Main process

- `apps/desktop/src/main/services/skill-installer-utils.ts`
  - Removed the fixed `GIT_CLONE_TIMEOUT_MS` (60s wall clock).
  - Added `GIT_CLONE_INACTIVITY_TIMEOUT_MS` (60s without git output) and
    `GIT_CLONE_OVERALL_TIMEOUT_MS` (10-minute hard cap), both exported.
  - Added `createCloneTimeoutGuard` (exported): two-deadline guard whose
    inactivity deadline re-arms on every `markActivity()` call; first fire
    disarms the guard permanently; `dispose()` cancels both timers.
  - `gitClone` wires `markActivity()` to stderr `data` events and rejects via
    the guard callbacks with specific diagnostics:
    - `Git clone timed out after 60s of no progress for URL: <sanitized>`
    - `Git clone exceeded the maximum duration of 600s for URL: <sanitized>`
  - Both timeout and non-zero-exit failure paths append the GitHub DNS hint
    when one resolves (see below). Spawn-error path rejects as before.
- `apps/desktop/src/main/services/skill-installer-remote.ts`
  - Added `GITHUB_GIT_IPV4_RANGES` (curated CIDRs from GitHub's published Git
    service ranges), `isOfficialGithubIpv4`, and
    `resolveGithubCloneDnsHint(url)`.
  - The hint resolver only acts on `github.com` hosts, bounds DNS to 3s via
    `Promise.race`, skips IPv6 and official-range answers, and never throws.

### Renderer

- `apps/desktop/src/renderer/services/skill-package-operation.ts`
  - `formatSkillPackageOperationError` now appends the sanitized
    `failure.summary` through `t("skill.packageFailure.withDetail", ...)`
    when a summary exists; plain copy is unchanged otherwise.
- `apps/desktop/src/renderer/components/skill/useCreateSkillGithubImport.ts`
  - `formatGitHubImportSummary` (now exported) appends a labeled
    `Failures:` block listing each `name: reason` line after the counts
    sentence when any import failed.
- `apps/desktop/src/renderer/components/skill/CreateSkillGithubImportPanel.tsx`
  - The notice container gains `whitespace-pre-line` so the failure block
    renders line-per-skill instead of collapsing.

### i18n

- Added `skill.packageFailure.withDetail` and
  `skill.githubImportFailureDetail` to `en`, `zh`, `zh-TW`, `ja`, `fr`, `de`,
  `es` (surgical insertion; JSON validity asserted per file).

## Tests

- `tests/unit/main/skill-git-clone-timeout.test.ts` (new): guard unit
  behavior (activity reset, single inactivity fire, overall cap beats
  activity, dispose), gitClone integration via mocked `spawn` + fake timers
  (slow-but-active clone completes past the old 60s wall clock, silence
  kill + diagnostic, overall-cap kill + diagnostic, hint appended on
  timeout and non-zero exit, no hint → original message).
- `tests/unit/main/skill-installer-remote.test.ts`: added CIDR boundary
  coverage for every published range (first/last/adjacent-out), IPv6
  non-classification, and `resolveGithubCloneDnsHint` branches (non-github
  host, malformed URL, official IP, redirected IP hint text, IPv6 answer,
  DNS failure, DNS stall past the 3s bound).
- `tests/unit/services/skill-package-operation.test.ts`: updated the
  diagnostics-formatting case to the new withDetail contract (this reversed
  the old "never expose diagnostics" expectation — the summary is sanitized
  main-process output, and surfacing it is FR-3); added empty-summary
  fallback case.
- `tests/unit/services/github-import-summary.test.ts` (new): counts-only
  rendering, failure block rendering, skipped-only rendering.

## Deviations From Design

- None material. The timeout diagnostic wording settled on
  "timed out after 60s of no progress" (design draft said "no progress for
  60s").

## Verification

- New/updated main-process tests: 84 passed across
  `skill-git-clone-timeout.test.ts` (16) and `skill-installer-remote.test.ts`
  (68), including the same-tick double-deadline race via an injected fake
  scheduler and the spawn-error path.
- New/updated renderer tests: 17 passed (`skill-package-operation.test.ts` +
  `github-import-summary.test.ts`).
- Changed-line coverage (computed from the exact `git diff` hunk ranges):
  **100% statements and 100% branches** across `skill-installer-utils.ts`,
  `skill-installer-remote.ts`, `skill-package-operation.ts`, and
  `useCreateSkillGithubImport.ts`. Whole-file aggregates remain lower due to
  pre-existing legacy gaps outside this change's hunks (recorded here, not
  introduced).
- Full desktop suite: 619 files / 5536 tests passed (`pnpm test -- --run`).
- `pnpm lint` and `pnpm typecheck` clean.

## Stable Docs Sync

- `spec/knowledge/behavior/skills.md`: added the clone abort-budget rule
  (60s inactivity / 10min cap, DNS redirection hint contract, renderer
  summary surfacing) next to the existing source-transport boundary rules.

## Follow-ups

- Re-sync `GITHUB_GIT_IPV4_RANGES` if GitHub publishes new Git service
  ranges; drift only weakens the hint, never clone outcomes.

> Shipped in AgentsHub v0.8.4 (release run 32708492490, promoted to latest on 2026-08-24).
