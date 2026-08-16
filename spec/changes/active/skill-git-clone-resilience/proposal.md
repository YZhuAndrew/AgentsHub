# Proposal

## Problem

Git-backed Skill import and source-update checks fail persistently for users on
networks where `github.com` is slow or DNS-redirected, and the failure gives no
actionable information.

Field evidence (local device DB, `skills.source_last_error`, 2026-08-11/12):

```
Error invoking remote method 'skill:getRemoteGitPackageSnapshot':
Error: Git clone timed out after 60s for URL: https://github.com/...
```

Three compounding defects:

1. `gitClone` in `apps/desktop/src/main/services/skill-installer-utils.ts`
   enforces a fixed 60s wall-clock timeout (`GIT_CLONE_TIMEOUT_MS`). A 6.7MB
   skill repository at fluctuating throughput (observed 1.7MB/s down to
   <112KB/s on a DNS-redirected `github.com`) is killed mid-transfer even
   while git is actively making progress. Retrying cannot succeed while the
   throughput dip lasts.
2. The renderer collapses every staging failure into
   `skill.packageFailure.sourceUnavailable` ("Skill 来源不可用，请检查来源地址后重试").
   The main process already produces a sanitized `failure.summary` ("Git clone
   timed out after 60s for URL: ..."), but it is dropped before display. The
   GitHub import panel additionally renders only aggregate counts
   (`githubImportSummary`), never per-skill failure reasons.
3. When `github.com` resolves outside GitHub's published address ranges (the
   observed case: `172.182.252.133` instead of `140.82.x.x`), nothing tells
   the user their DNS is redirecting Git traffic; the generic "source
   unavailable" copy sends them hunting for a wrong cause.

## Scope

- Replace the fixed clone timeout with an inactivity-based guard: 60s without
  any git output kills the clone; an overall 10-minute cap bounds runaway
  clones.
- Surface the sanitized `failure.summary` in user-visible package-operation
  errors, and list per-skill failure reasons in the GitHub import summary.
- On clone failure, best-effort DNS check: when `github.com` resolves to an
  IPv4 outside GitHub's published Git ranges, append a redirection hint to the
  failure detail.

## Non-Goals

- No change to clone transport security (SSRF/HTTPS/SSH gating stays as is).
- No in-app Git proxy configuration UI; the hint recommends the existing
  `git config --global http.<url>.proxy` workaround.
- No change to `gitListRemoteBranches`/`gitGetCurrentBranch` timeouts.
- No renderer redesign of the import panel beyond showing failure reasons.

## Rollback

Single-commit revert; no schema, IPC contract, or persistence changes. The new
renderer copy keys and main-process helper exports can revert with the code.

## Impacted User Flows

- Create Skill → GitHub repository URL import (scan then install).
- Skill Store install / update from Git-backed sources.
- Installed-skill "check for updates" (`getRemoteGitPackageSnapshot` clone).
