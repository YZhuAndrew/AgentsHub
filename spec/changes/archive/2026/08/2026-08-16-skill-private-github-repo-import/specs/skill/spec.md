# Skill Private GitHub Repository Import — Behavior Delta

## Domain: skill (Git-backed package ingress)

### ADDED Requirements

#### FR-001: Authenticated GitHub clone

- When a GitHub personal access token is configured and the clone/list URL
  is `https://github.com/...`, `gitClone` and `gitListRemoteBranches` SHALL
  authenticate the spawned git process:
  - credentials are provided via `GIT_ASKPASS` (secret-free helper script)
    plus `GIT_TERMINAL_PROMPT=0` and token environment variables;
  - the clone invocation SHALL disable other credential helpers
    (`-c credential.helper=`) so only the injected credential is used;
  - the token MUST NOT appear in the git process argv, in the clone URL, in
    `.git/config`, or in any error diagnostic;
  - the askpass script SHALL live in a 0700 temporary directory and be
    removed when the child process exits (success, failure, or timeout).

#### FR-002: Unauthenticated behavior unchanged

- With no token configured, or for non-GitHub hosts and SSH-style URLs,
  clone invocations SHALL be identical to today: same argv, no injected
  environment keys, no askpass artifacts.

#### FR-003: User guidance copy

- `settings.githubTokenDesc` / `settings.githubTokenScopeHint` SHALL state
  that the token also authenticates private-repository Skill imports and
  which scopes are required (classic: `repo`; fine-grained: Contents
  read-only).
- `skill.remoteStoreInvalidRepoHint` SHALL mention that a missing token or
  insufficient scope makes private repositories appear as "not found".
- All copy ships in the 7 supported locales.

### Scenarios

- Private repo import with valid token: scan (API) and install (clone) both
  authenticate; skill installs; later update checks authenticate too.
- Private repo with no token: scan fails with the not-found hint that
  explains private-repository token requirements.
- Public repo with token configured: clone authenticates transparently
  (GitHub accepts token auth for public repos); no behavior regression.
- gitea.example.com clone with token configured: no injection, unchanged
  invocation.
- Token leakage: process argv, URL, `.git/config`, and diagnostics never
  contain the token value.
- Clone failure with token active: askpass temp directory is removed.

## Traceability

| Requirement | Design    | Verification | Task    |
| ----------- | --------- | ------------ | ------- |
| `FR-001`    | `DES-001` | `TEST-001`   | `T-001` |
| `FR-002`    | `DES-001` | `TEST-002`   | `T-002` |
| `FR-003`    | `DES-002` | `TEST-003`   | `T-003` |
