# Design — Skill source update check progress

## Approach

Reuse the existing `SKILL_PACKAGE_OPERATION_PROGRESS` channel and
`SkillImportProgressDetail` shape instead of adding a new channel. The
check path reuses `kind: "scan"`; the apply path already emits `install`.

## Affected modules

| Module | Change |
| --- | --- |
| `apps/desktop/src/main/services/skill-installer-remote-package.ts` | `withRemoteGitSkillPackage` accepts `onProgress` and forwards it to `cloneGitRepoWithCodeloadFallback` plus a `reading-files` scanning stage; the two public entry points accept and forward it. |
| `apps/desktop/src/main/ipc/skill/local-repo-handlers.ts` | The snapshot and fingerprint handlers accept optional `requestId`, build a `createSkillProgressSender` (channel `SKILL_PACKAGE_OPERATION_PROGRESS`, kind `scan`), and pass the callback down. |
| `apps/desktop/src/preload/api/skill.ts` | `getRemoteGitPackageSnapshot` / `getRemoteGitPackageFingerprint` accept and forward `requestId`. |
| `apps/desktop/src/renderer/stores/skill/skill-registry-actions.ts` + `skill-source-update-workflow.ts` + `skill-store-types.ts` | Thread `options.requestId` from `getInstalledSkillSourceUpdateStatus` and `updateInstalledSkillFromSource` into the preload calls and `SkillPackageOperationRequest`. |
| `apps/desktop/src/renderer/components/skill/useSkillSourceUpdate.ts` | Generate ids (`skill-<ts36>-<rand>`), subscribe via `onPackageOperationProgress`, keep only the active id, clear on settle, expose `progress`. |
| `apps/desktop/src/renderer/components/skill/SkillDetailHeader.tsx` | Button label becomes localized phase text plus percent while checking/updating. |
| `apps/desktop/src/main/services/skill-installer-remote.ts` | `GITHUB_GIT_IPV4_RANGES` gains `20.205.243.166/32` (live `api.github.com/meta` git list, 2026-09-01) so the DNS hint stops blaming legitimate GitHub addresses. |
| `apps/desktop/src/renderer/i18n/locales/*.json` (7) | `skill.progress.*` keys for `cloning-repository`, `downloading-repository-archive`, `reading-files`, plus percent interpolation. |

## Data / contract impact

- IPC request options gain an optional `requestId` string on two existing
  channels; no channel names or payload types change. Legacy callers that
  omit it keep the exact previous behavior (sender is `undefined`).
- No persistence, schema, or runtime-path changes.

## Tradeoffs

- Reusing the import channel keeps one progress surface; the import modal's
  batch-active flag is the only cross-consumer filter, and the modal blocks
  concurrent detail-page operations, so no event cross-talk is reachable.
- Clone percent comes only from git's `--progress` stream; the codeload
  fallback reports stage text without percent (its body reader is not
  plumbed for progress and the archive is usually small).

## Verification

- Handler tests: with `requestId` → events emitted with matching id;
  without → none.
- Service tests: `withRemoteGitSkillPackage` forwards stages and percent.
- Store tests: `getInstalledSkillSourceUpdateStatus` passes `requestId`
  through to the preload snapshot call.
- Hook/Header: progress state maps to localized label and clears after the
  operation settles (component test).
- `isOfficialGithubIpv4` covers the added range.
