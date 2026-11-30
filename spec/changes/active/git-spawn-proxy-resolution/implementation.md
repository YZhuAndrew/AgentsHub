# Implementation: git-spawn-proxy-resolution

## What shipped

- `network-proxy.ts`:
  - `parseResolveProxyString`: PAC-style `resolveProxy` responses → proxy URL
    (`PROXY`/`HTTPS PROXY` → `http://`, `SOCKS`/`SOCKS5` → `socks5://`,
    `DIRECT`/garbage → null).
  - `buildGitSpawnEnv(targetUrl?)`: manual mode returns the full proxy
    variable set (upper + lower case, `NO_PROXY` from bypass); system mode
    resolves the session proxy via `session.resolveProxy` (failures degrade
    to an empty env with a warning); direct mode returns `{}`.
  - `detectLocalProxy(portCandidates?, options?)`: bounded TCP probe of
    common loopback proxy ports (7890/7897/1087/1080/8118/10809, 300ms each),
    returns `http://127.0.0.1:<port>` or null; host/timeout injectable for
    tests.
- `skill-installer-utils.ts`: `gitClone` and `gitListRemoteBranches` now
  merge `buildGitSpawnEnv(url)` into the child env explicitly (auth env still
  spreads last and wins). The local `gitGetCurrentBranch` spawn is untouched
  (no network). `resolveCloneNetworkHints` consolidates the failure
  diagnostics for both the timeout guard and non-zero exit paths: DNS
  redirection hint plus — only when the active proxy mode is not manual — a
  "local proxy detected at …" suggestion.
- New IPC `settings:detectLocalProxy` (`{proxyUrl: string | null}`) with
  handler in `settings.ipc.ts`, preload `settingsApi.detectLocalProxy()`,
  and a "Detect local proxy" button in `NetworkSettings.tsx` that fills
  host/port on success and shows localized toasts in both outcomes.
- i18n: `settings.networkProxyDetect`, `networkProxyDetectFound`,
  `networkProxyDetectNotFound` in all 7 locales.

## Deviations from design

- No 60s cache on system-proxy resolution: `session.resolveProxy` is cheap
  and per-spawn resolution keeps behavior fresh after proxy changes without
  cache invalidation concerns.

## Verification

- Targeted: `network-proxy.test.ts` (16), `skill-git-clone-auth.test.ts`
  (13, incl. env passthrough, auth-wins, and failure-hint branches),
  `network-settings.test.tsx` (3), `skill-installer-utils.test.ts` (86) —
  all green.
- Full desktop suite: 682 files / 6,093 tests passed.
- `pnpm spec:index` + `spec:index:check` + `spec:traceability` (11 changes)
  passed.
- ESLint (desktop, 0 warnings) passed. Note: the repo-wide
  `pnpm lint` file-size gate currently fails on two files with pre-existing
  uncommitted edits not belonging to this change
  (`SkillFullDetailPage.tsx` 1504/1500 lines, `SkillProjectsView.tsx`
  1629/1500; HEAD versions are 1499 and 1308).

## Follow-ups

- The detected-proxy hint is English-only main-process diagnostics text,
  consistent with existing hints; localized user-facing copy lives in the
  settings UI.
- SSH (`git@`) clone URLs are not proxied (out of scope, noted in proposal).
