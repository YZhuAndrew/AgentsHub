# Proposal

## Problem

Users cannot import or manage Skills from their own private GitHub
repositories. The scan phase already attaches the configured GitHub
personal access token to `api.github.com` / `raw.githubusercontent.com`
requests (issue #108), so repository metadata, tree, and raw file fetches
authenticate once the token has private-read scope — but the install and
update phases spawn `git clone https://github.com/owner/repo` without any
credentials, so private repositories fail during staging with
"Authentication failed" (or worse, stall on a credential prompt the GUI
process cannot answer).

## Scope

- `gitClone` and `gitListRemoteBranches` authenticate `https://github.com`
  clones with the stored PAT when one is configured:
  - credentials are delivered through `GIT_ASKPASS` + process environment
    variables only — never embedded in the clone URL, never in the git
    process argv, never written to `.git/config`;
  - other credential helpers are disabled for the injected clone
    (`-c credential.helper=`) so behavior is deterministic;
  - unauthenticated clones (public repositories, no token, non-GitHub
    hosts, SSH URLs) are byte-for-byte unchanged.
- The askpass helper script is a secret-free static shell script created in
  a 0700 temp directory and removed when the child process exits.
- Settings copy (`settings.githubTokenDesc`, `settings.githubTokenScopeHint`)
  and the repository-not-found hint (`skill.remoteStoreInvalidRepoHint`)
  explain private-repository usage and required scopes (classic `repo`;
  fine-grained Contents: read-only), in all 7 locales.

## Non-Goals

- No change to token storage or encryption (existing `settings.githubToken`
  + canonical reader hook are reused as-is).
- No SSH-agent forwarding for GUI launches; SSH URLs keep current behavior
  and their existing diagnostics.
- No Gitea/self-hosted private-auth support beyond what exists
  (trusted installed-source private-network HTTP already works).
- No new settings UI; the existing token field gains copy only.

## Rollback

Single-commit revert. No schema, IPC contract, or storage-layout change.

## Impacted User Flows

- Create Skill → GitHub repository URL import from a private repository.
- Skill Store install/update and installed-skill update checks for
  private Git-backed sources (all flow through `gitClone`).
