# Proposal — visible progress for Skill source update checks and updates

## Phase And Status

- Phase: implement
- Status: implemented (uncommitted; pending user review)
- Primary requirement: `FR-PROG-001` (a Skill source update check emits live
  progress events: clone stage, archive fallback stage, and clone percent),
  `FR-PROG-002` (a Skill source update apply emits the same progress on the
  existing package-operation channel and the detail page shows it),
  `FR-PROG-003` (the detail header check/update button shows the live phase
  and percent instead of a bare spinner label).
- Exit condition: checking or updating a git-backed Skill from the detail
  page shows per-stage progress; suites green.

## Why

Field report 2026-09-01: checking updates for `yzhu-writer-gzh` appears
stuck on "检查中" for minutes. Investigation shows three stacked causes:

1. The bound source repository `github.com/YZhuAndrew/yzhu-skills` no longer
   exists publicly (API, codeload, and raw all answer 404; the user account
   is gone). The check can never succeed for this Skill until it is rebound
   or detached — user action, not code.
2. On this network `git clone` to github.com hangs until the 60s inactivity
   timeout before the codeload fallback runs, so every check of a
   github.com-hosted Skill pays at least a minute of silent waiting.
3. The check path (`getRemoteGitPackageSnapshot` /
   `getRemoteGitPackageFingerprint`) emits no progress events at all, and the
   detail-page update flow never subscribes to the existing
   package-operation progress channel — the UI can only show a bare
   "Checking"/"Updating" label.

Causes 1–2 need user action or a separate behavior decision. Cause 3 is the
gap this change closes: make the existing wait observable.

## Scope

- `SKILL_GET_REMOTE_GIT_PACKAGE_SNAPSHOT` and
  `SKILL_GET_REMOTE_GIT_PACKAGE_FINGERPRINT` accept an optional `requestId`
  and emit `SkillImportProgressDetail` events (kind `scan`) on the existing
  `SKILL_PACKAGE_OPERATION_PROGRESS` channel: clone percent while cloning,
  `downloading-repository-archive` while the codeload fallback downloads,
  and a `reading-files` stage while fingerprinting.
- `withRemoteGitSkillPackage` and the two snapshot/fingerprint service
  entry points accept an optional progress callback and forward it to
  `cloneGitRepoWithCodeloadFallback`.
- Preload passes `requestId` through for the two APIs.
- Renderer store threads a caller-supplied `requestId` from
  `getInstalledSkillSourceUpdateStatus` / `updateInstalledSkillFromSource`
  down to the preload calls and into `SkillPackageOperationRequest`.
- `useSkillSourceUpdate` generates the correlation ids, subscribes to
  package-operation progress filtered by the active id, and exposes the
  latest progress detail; `SkillDetailHeader` renders phase text plus clone
  percent on the check/update button.
- i18n: new progress keys in all 7 locales.
- `GITHUB_GIT_IPV4_RANGES` gains `20.205.243.166/32` (and keeps the rest):
  the live `api.github.com/meta` git list includes it, and its absence made
  the recorded DNS hint blame DNS redirection for a legitimate GitHub
  address during this incident.

## Non-goals

- No change to clone timeout budgets (the 60s dead wait remains; shortening
  it risks killing slow-but-alive clones and is a separate behavior
  decision to record before implementation).
- No auto-rebind or auto-detach when the source repository disappears.
- No progress UI on the bulk "check all updates" run.

## Risks

- Progress events without a `requestId` degrade to no-ops (existing sender
  behavior), so legacy callers are unaffected.
- Check-path events reuse the import modal's channel and batch-active
  filter; the modal blocks concurrent installs so cross-talk is not
  reachable through the UI.
