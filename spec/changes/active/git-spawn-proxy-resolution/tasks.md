# Tasks: git-spawn-proxy-resolution

## T1 Proxy env primitives (test-first)

- [x] T1.1 Failing tests: `parseResolveProxyString` (PROXY / HTTPS PROXY /
      SOCKS / SOCKS5 / DIRECT / garbage), `buildGitSpawnEnv` (manual,
      manual+bypass, system with session mock, direct, empty config,
      resolution failure), `detectLocalProxy` (open port via real net
      server, closed ports, candidate ordering, non-routable timeout).
- [x] T1.2 Implemented in `network-proxy.ts`; tests green (16).

## T2 Git spawn wiring

- [x] T2.1 Failing tests: clone spawn env includes proxy vars; auth env
      wins on conflicts (GIT_ASKPASS).
- [x] T2.2 Updated clone + ls-remote spawn sites in
      `skill-installer-utils.ts` (local `gitGetCurrentBranch` intentionally
      untouched); existing exact-options assertions relaxed to
      `objectContaining`.

## T3 Diagnostics + settings entry

- [x] T3.1 `resolveCloneNetworkHints` covers timeout-guard and non-zero
      exit failure paths; hint suppressed when a manual proxy is already
      configured; tests with mocked detector (found / none / manual).
- [x] T3.2 `SETTINGS_DETECT_LOCAL_PROXY` channel + handler + preload +
      `NetworkSettings.tsx` detect button (fills host/port, toasts on
      found/not-found); component tests for both outcomes.
- [x] T3.3 i18n keys ×7 locales.

## T4 Verification

- [x] T4.1 Targeted tests green.
- [x] T4.2 Full desktop suite green (682 files / 6,093 tests).
- [x] T4.3 ESLint green; repo file-size gate failure pre-exists from
      unrelated uncommitted work (recorded in implementation.md).
- [x] T4.4 implementation.md updated; spec:index + traceability pass.
