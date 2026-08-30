# Design — codeload tarball fallback

## Components

- `apps/desktop/src/main/services/skill-tar-extractor.ts` —
  `extractSkillTarGzArchive(bytes, extractDir, { stripTopLevelDir })`.
  fflate `gunzipSync` + a minimal ustar/pax reader (no new dependency).
  Guards mirror the zip extractor: same `MAX_SKILL_PACKAGE_*` budgets, same
  ignore policy (`shouldIgnoreSkillDirectoryEntry`), duplicate-path
  detection, `isPathWithin` traversal guard. Symlinks/hardlinks are never
  materialized. pax `path`/`size` overrides and GNU long-name entries are
  supported; `x`/`g` headers are never written. `stripTopLevelDir` removes
  GitHub's single `repo-ref/` root so the layout matches a clone working
  tree.
- `apps/desktop/src/main/services/skill-git-codeload.ts` —
  `cloneGitRepoWithCodeloadFallback`: `git clone` first; on failure, for
  `github.com` only, fetch
  `https://codeload.github.com/<owner>/<repo>/tar.gz/<ref>` (raw ref: branch
  name, tag, or `HEAD`) and extract into the same staging dir. Any fallback
  failure rethrows the original clone error. PAT is read via
  `readGithubTokenSetting` (same guarded pattern as the clone auth).
- `skill-installer-remote.ts`: `codeload.github.com` added to
  `GITHUB_AUTH_HOSTS` (token attach; redirects still drop it).
- `skill-installer-remote-package.ts`: both `gitClone` call sites (package
  install/update and fingerprint/snapshot) go through the wrapper; the
  extracted tree is validated by the same selector/safety/fingerprint code
  as a clone.
- Renderer: progress token `downloading-repository-archive` mapped to
  `skill.importProgress.downloadingArchive` in all 7 locales.

## Verification

- `skill-tar-extractor.test.ts` (7): strip/no-strip, pax long paths,
  traversal rejection, symlink skipping, ignore-policy entries, size budget.
- `skill-git-codeload-fallback.test.ts` (5): URL building (branch/HEAD/
  non-github), tarball fallback success with staging layout and progress
  token, no fallback on clone success, original error preserved on fallback
  failure, non-github never falls back.
- Existing `skill-installer-remote-git-package` (16), clone timeout/auth,
  local-zip suites: no regression (one mock-call assertion updated for the
  wrapper's argument shape).
- `tsc --noEmit`, eslint on touched files: clean.

## Traceability

- FR-CLD-001 → wrapper + allowlist + call-site wiring → fallback tests.
- FR-CLD-002 → tar extractor → extractor tests.

## Addendum — token allowlist contract change (issue #108)

`GITHUB_AUTH_HOSTS` previously excluded `codeload.github.com` (a test
asserted it as untrusted). The fallback gives that host a legitimate role:
private repos are only fetchable there with the user's PAT. codeload is
GitHub-owned content infrastructure in the same trust class as the
`GIT_ASKPASS` clone credential injection accepted 2026-08-16; the token
still never reaches redirect targets off the allowlist. The issue #108 test
was updated accordingly (codeload asserted trusted; all other non-allowlist
hosts, including the `github.com` git endpoint and lookalike hosts, remain
asserted untrusted).
