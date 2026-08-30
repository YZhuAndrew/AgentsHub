# Proposal — codeload tarball fallback for GitHub skill imports

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-CLD-001` (a failed `git clone` of a github.com
  repository falls back to the codeload tarball transport before failing),
  `FR-CLD-002` (tarball extraction is bounded and traversal-safe).
- Exit condition: a GitHub package install/update succeeds via the tarball
  path when clone fails; suites green.

## Why

This machine's network path to github.com is DNS-hijacked (documented
2026-08-16): `git clone` throughput collapses to ~400 KB/s and fails even
with the extended inactivity/overall budget. skillkit demonstrates that
codeload tarball downloads (`codeload.github.com/<owner>/<repo>/tar.gz/<ref>`)
are a reliable single-HTTPS-GET alternative for the same content.

## Scope

- New bounded `.tar.gz` extractor (fflate `gunzipSync` + a minimal
  ustar/pax reader; no new dependency) sharing the skill-package budget
  constants and ignore policy; symlinks are not materialized.
- `cloneGitRepoWithCodeloadFallback`: try `git clone`; on failure, for
  github.com repositories only, download the codeload tarball and extract it
  into the same staging directory (top-level `repo-ref/` component
  stripped). Any tarball failure rethrows the original clone error — the
  fallback never masks or replaces the clone diagnostic.
- `codeload.github.com` joins `GITHUB_AUTH_HOSTS` so a configured PAT also
  unlocks private-repo tarballs (mirrors the 2026-08-16 GIT_ASKPASS clone
  auth); tokens never attach to redirect targets (existing logic).
- New progress token `downloading-repository-archive` localized in 7
  locales.

## Non-goals

- No fallback for non-github hosts (self-hosted Gitea keeps git transport).
- No change to selector resolution, safety scans, or fingerprints — the
  extracted tree is validated by the same code path as a clone.

## Risks

- Tar parser edge cases: mitigated by pax `path`/`size` handling, budget
  limits identical to the zip extractor, and tests covering long paths,
  traversal, symlinks, and duplicates.

## Rollback

Revert the commit; clone behavior is unchanged when the fallback never
triggers.
