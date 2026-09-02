# Implementation — Skill source update check progress

## What shipped

- Check-path progress: `SKILL_GET_REMOTE_GIT_PACKAGE_SNAPSHOT` and
  `SKILL_GET_REMOTE_GIT_PACKAGE_FINGERPRINT` accept an optional `requestId`
  and emit `SkillImportProgressDetail` events (kind `scan`) on
  `SKILL_PACKAGE_OPERATION_PROGRESS`: `cloning-repository` with live git
  clone percent, `downloading-repository-archive` when the codeload fallback
  engages, and `reading-files` before the package is fingerprinted.
- `withRemoteGitSkillPackage` (and the two service entry points) accept an
  optional `onProgress` callback; `cloneGitRepoWithCodeloadFallback` forwards
  the git clone percent callback and stage messages. Callers without a
  callback keep the exact previous call shapes.
- Preload passes `requestId` through for both APIs; the shared progress
  sender now also bails out when the invoke event carries no sender.
- Renderer threading: `getInstalledSkillSourceUpdateStatus(skillId, {
  requestId })` reaches the remote git snapshot/fingerprint preload calls;
  `updateInstalledSkillFromSource(skillId, { requestId })` lands in
  `SkillPackageOperationRequest.requestId` (preload honors the explicit id
  instead of generating its own).
- New `useSourceUpdateProgress` hook: generates ids, subscribes to
  package-operation progress filtered by the active id, clears on settle.
  `useSkillSourceUpdate` registers a fresh id per check / update /
  confirm-overwrite action and exposes `progress`.
- `SkillDetailHeader` shows the localized phase label (and rounded clone
  percent) on the check/update button while an operation runs; new
  `skill.progress*` keys added to all 7 locales.
- `GITHUB_GIT_IPV4_RANGES` updated to the live `api.github.com/meta` git
  snapshot (2026-09-01) unioned with the legacy ranges: adds the regional
  /32 addresses including `20.205.243.166` (observed in this incident) and
  `172.182.252.133/32` — the former field-case "DNS redirect" example is now
  an official GitHub address, so its test fixtures moved to a TEST-NET
  address.

## What changed during execution

- The planned codeload-progress percent (downloading percent) is not
  emitted: the archive body reader is not plumbed for progress. The fallback
  reports stage text only, matching the import-path behavior.
- `createSkillProgressSender` gained an `!event?.sender` guard so direct
  handler invocation (tests) with a requestId stays a no-op.

## Verification

- New tests: service progress forwarding (clone percent, fallback stage,
  reading stage, callback-optional), IPC handler emission (with/without
  requestId, non-string requestId rejection, event payload shape), store
  correlation-id threading for check and update, `useSourceUpdateProgress`
  filtering/reset/id-uniqueness, expanded `isOfficialGithubIpv4` table.
- Updated assertions in `skill-full-detail-async-actions.test.tsx` and
  `skill-i18n-detail.test.tsx` to the new `(id, { requestId })` contract.
- Full desktop unit suite: 5903 passed / 4 failed before the two test-file
  assertion updates; the two updated files then passed 35/35. No production
  code changed after the full run.
- `pnpm typecheck` clean; ESLint clean (0 warnings) on all touched files.
- `pnpm spec:index` regenerated; `--check` passes.

## Follow-ups

- The 60s github.com clone dead wait remains (behavior-boundary decision
  recorded in `tasks.md`).
- `yzhu-writer-gzh` / `yzhu-writer-gov` still point at the disappeared
  `github.com/YZhuAndrew/yzhu-skills` repository; they need a rebind or
  detach in the UI.
