# Design: git-spawn-proxy-resolution

## Module boundary

All new main-process logic lives in `network-proxy.ts` (523 lines, proxy
domain owner): `buildGitSpawnEnv`, `resolveSystemProxyUrl`,
`parseResolveProxyString`, `detectLocalProxy`. Git call sites in
`skill-installer-utils.ts` only consume `buildGitSpawnEnv`. Local proxy
detection is a pure-ish `net.connect` probe — no Electron imports — so it is
testable in the node vitest environment.

## System proxy resolution

`resolveSystemProxyUrl(targetUrl)` calls
`session.defaultSession.resolveProxy(targetUrl)` and parses the PAC-style
response (`parseResolveProxyString`):

- `PROXY host:port` → `http://host:port`
- `HTTPS PROXY host:port` → `http://host:port`
- `SOCKS5 host:port` / `SOCKS host:port` → `socks5://host:port`
- `DIRECT` / empty → `null`

The Electron `session` import is already a dependency of network-proxy.ts.
`buildGitSpawnEnv` accepts an optional injected resolver for tests and caches
the resolved value per (mode, host:port) for 60s to avoid a resolveProxy round
trip on every spawn.

## buildGitSpawnEnv(targetUrl?)

```
manual:
  proxyUrl = buildProxyUrl(active)            // existing helper
  if (!proxyUrl || bypassed(targetUrl)) -> {}
  env = {HTTPS_PROXY, HTTP_PROXY, ALL_PROXY, https_proxy, http_proxy,
         all_proxy: proxyUrl, NO_PROXY, no_proxy: bypass}
system:
  resolved = await resolveSystemProxyUrl(targetUrl ?? "https://github.com")
  if (!resolved) -> {}
  env = same shape with resolved
direct:
  {}
```

Git spawn sites change from
`...(auth ? { env: { ...process.env, ...auth.env } } : {})` to
`env: { ...process.env, ...(await buildGitSpawnEnv(url)), ...auth?.env }` so
auth always wins and the proxy is explicit rather than inherited-by-accident.

## detectLocalProxy

`net.connect({host: "127.0.0.1", port})` per candidate with a 300ms timeout,
first `connect` wins, socket destroyed immediately. Candidate list
`[7890, 7897, 1087, 1080, 8118, 10809]` overridable via parameter for tests.
No persistent cache: callers (clone failure path, settings button) invoke it
at most once per user-visible event.

## Diagnostics + settings UI

- `skill-installer-utils.ts` clone failure path: after the existing
  `resolveGithubCloneDnsHint`, if `getActiveNetworkProxySettings().mode !==
  "manual"` and `detectLocalProxy()` returns a URL, append:
  `; local proxy detected at <url> — configure it in Settings > Network
  Proxy to route through it` (English, like existing hints; logged context).
- New IPC channel `settings:detectLocalProxy` (shared constants) →
  `settings.ipc.ts` handler returns `{ proxyUrl: string | null }` → preload
  `window.api.settings.detectLocalProxy()` → `NetworkSettings.tsx` adds a
  "detect local proxy" button that fills host/port when found and shows a
  toast otherwise.

## Test strategy

- `parseResolveProxyString`: PROXY / HTTPS PROXY / SOCKS / DIRECT / garbage.
- `buildGitSpawnEnv`: manual (with/without bypass), system (injected
  resolver), direct, no-config manual; caching behavior.
- `detectLocalProxy`: real `net.createServer` for open port; closed port;
  timeout fallback; ordering.
- Spawn sites: assert child env includes proxy vars and auth merge wins
  (existing skill-installer-utils tests extended).
- Component: NetworkSettings detect button fills host/port (or shows
  not-found toast).
