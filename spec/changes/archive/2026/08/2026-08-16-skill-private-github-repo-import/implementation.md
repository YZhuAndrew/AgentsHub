# Implementation

## Status

Implemented and verified. Shipped in AgentsHub v0.8.4 (release run 32708492490, promoted to latest on 2026-08-24).

## What Shipped

### Main process (`apps/desktop/src/main/services/skill-installer-utils.ts`)

- New `createGithubCloneAuth(url)`: for `https://github.com/...` URLs with a
  configured GitHub PAT (read via the existing
  `readGithubTokenSetting`/canonical reader), creates a 0700 temp directory
  (`prompthub-git-auth-*`) containing a secret-free askpass script that
  answers git credential prompts (`Username*`/`Password*`) from
  `CLONE_GIT_USERNAME` / `CLONE_GIT_TOKEN` environment variables.
- `gitClone` and `gitListRemoteBranches` accept the auth object when
  present:
  - argv gains `-c credential.helper=` ahead of the subcommand so only the
    injected credential is used;
  - spawn env merges `GIT_ASKPASS`, `GIT_TERMINAL_PROMPT=0`,
    `CLONE_GIT_USERNAME=x-access-token`, `CLONE_GIT_TOKEN`;
  - the askpass directory is removed from the child `close` and `error`
    handlers (both fire on success, failure, and post-timeout kill), with
    an idempotent `rm`.
- No token configured / non-GitHub host / SSH URL / settings DB
  unavailable → invocations are byte-for-byte unchanged (no argv prefix, no
  env override, no temp artifacts).
- Security posture: the token never appears in argv (invisible to `ps`),
  the clone URL (so `sanitizeSkillPackageSourceUrl` diagnostics stay
  accurate), `.git/config`, or any log/diagnostic string.

### Copy (7 locales)

- `settings.githubTokenDesc`: documents private-repository import/update
  support and environment-only git delivery.
- `settings.githubTokenScopeHint`: public = no scope; private = classic
  `repo` or fine-grained Contents read-only.
- `skill.remoteStoreInvalidRepoHint`: private repos surface as "not found"
  without a token with read access.

## How Private Repositories Flow End-to-End Now

1. Scan: `fetchRemoteContent` already attaches the token to
   `api.github.com` metadata/tree and `raw.githubusercontent.com` content
   requests (existing issue #108 wiring) — private repos list once the
   token has read scope.
2. Install/update/check: every clone and `ls-remote` goes through the
   authenticated `gitClone`/`gitListRemoteBranches` above.

## Tests

- `apps/desktop/tests/unit/main/skill-git-clone-auth.test.ts` (8 tests):
  injection (argv prefix order, env keys, token absent from argv), askpass
  script executable + secret-free + env-driven answers (executed via
  `/bin/sh`), artifact cleanup after failed clone, `ls-remote` parity, and
  the four unchanged paths (no token, non-GitHub host, SSH URL, settings DB
  unavailable).
- Adjacent suites re-run green: skill-installer-utils, git-clone-timeout,
  canonical-install (102 tests).

## Verification

- New auth tests: 8/8 passed.
- Adjacent main suites: 3 files / 102 tests passed.
- Full desktop suite: 621 files / 5 545 tests passed (includes the two
  hint-copy component tests updated to the new guidance text).
- `pnpm lint` + `pnpm typecheck`: clean.

## Stable Docs Sync

- Planned at converge: `spec/knowledge/behavior/skills.md` gains the
  private-repo auth contract line (token scope of use, environment-only
  delivery, credential-helper isolation).
