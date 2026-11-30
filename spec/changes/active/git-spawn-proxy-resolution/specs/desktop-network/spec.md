# Spec Delta: desktop-network — git spawn proxy resolution

## ADDED Requirements

### Requirement: explicit git spawn proxy environment

The main process SHALL provide `buildGitSpawnEnv(targetUrl?)` that returns the
proxy environment variables to inject into spawned git processes:

- manual mode with a configured proxy: `HTTPS_PROXY`, `HTTP_PROXY`,
  `ALL_PROXY` (and lowercase variants) set to the proxy URL, plus
  `NO_PROXY`/`no_proxy` from the bypass rules;
- system mode: the proxy URL resolved from the Electron session for the
  target host, mapped to the same variables;
- direct mode: no proxy variables added beyond the ambient process
  environment.

#### Scenario: manual mode produces explicit env

- **WHEN** the active proxy mode is manual with host/port configured
- **THEN** `buildGitSpawnEnv` returns uppercase and lowercase proxy variables
  and `NO_PROXY` from bypass rules

#### Scenario: system mode resolves the session proxy

- **WHEN** the active proxy mode is system and the session reports
  `PROXY 127.0.0.1:7890` for `https://github.com`
- **THEN** `buildGitSpawnEnv("https://github.com/…")` returns proxy variables
  pointing at `http://127.0.0.1:7890`

#### Scenario: direct mode adds nothing

- **WHEN** the active proxy mode is direct
- **THEN** `buildGitSpawnEnv` returns an empty object

#### Scenario: bypassed target is not proxied

- **WHEN** the target host matches a bypass rule in manual mode
- **THEN** no proxy variables are added

### Requirement: git clone/ls-remote use the resolved env

Every spawned git process in the skill installer (`clone`, `ls-remote`,
`branch --show-current`) SHALL merge `buildGitSpawnEnv` output into the child
environment, preserving auth env overrides.

#### Scenario: spawn receives proxy env

- **WHEN** a git clone runs in manual proxy mode
- **THEN** the spawned process env includes the configured proxy variables
  and the auth variables still win for conflicting keys

### Requirement: local proxy detection

The main process SHALL expose `detectLocalProxy()` that probes common local
proxy ports on `127.0.0.1` with a short per-port timeout and returns the first
reachable endpoint as `http://127.0.0.1:<port>`, or `null` when none accept a
connection. The result SHALL be exposed to the renderer via a validated IPC
channel and used to enrich git clone failure diagnostics when no manual proxy
is configured.

#### Scenario: open port is detected

- **WHEN** a listener accepts TCP connections on one of the probed ports
- **THEN** `detectLocalProxy` returns `http://127.0.0.1:<port>`

#### Scenario: nothing listening

- **WHEN** all probed ports refuse or time out
- **THEN** `detectLocalProxy` returns `null`

#### Scenario: clone failure suggests the detected proxy

- **WHEN** a github clone fails with a network error and a local proxy is
  detected while the app is not configured to use it
- **THEN** the failure message includes a hint naming the detected endpoint
