# Implementation — codeload tarball fallback

## What shipped

- `skill-tar-extractor.ts` (new): bounded `.tar.gz` extraction via fflate
  `gunzipSync` + a minimal ustar/pax reader. Budgets, ignore policy,
  duplicate detection and traversal guards mirror the zip extractor.
  Handles pax `path`/`size` overrides (one parsing fix found by tests: the
  length prefix and trailing newline must be stripped from record bodies),
  GNU long-name entries, and never materializes symlinks/hardlinks.
  `stripTopLevelDir` removes GitHub's single `repo-ref/` root.
- `skill-git-codeload.ts` (new): `cloneGitRepoWithCodeloadFallback` — clone
  first; on failure for github.com only, fetch
  `codeload.github.com/<owner>/<repo>/tar.gz/<ref>` (raw ref or HEAD) and
  extract into the same staging dir; fallback failures rethrow the original
  clone error. PAT read via the same guarded `readGithubTokenSetting`
  pattern as clone auth.
- `skill-installer-remote-package.ts`: both `gitClone` call sites (package
  install/update; fingerprint/snapshot) now use the wrapper. Selector
  resolution, safety scans and fingerprints are unchanged — the extracted
  tree is validated identically to a clone.
- `skill-installer-remote.ts`: `codeload.github.com` added to
  `GITHUB_AUTH_HOSTS` so PATs cover private-repo tarballs; redirects away
  from the allowlist still drop the token.
- Renderer: progress token `downloading-repository-archive` mapped to
  `skill.importProgress.downloadingArchive` in 7 locales.

## Deviations

- One existing assertion in `skill-installer-remote-git-package.test.ts`
  checked `gitClone`'s fourth argument (implementation detail); updated for
  the wrapper's argument shape — behavior under test is unchanged.

## Verification

- `skill-tar-extractor.test.ts` 7/7; `skill-git-codeload-fallback.test.ts`
  5/5 (URL building, fallback success incl. staging layout + progress token,
  clone-success no-op, original error preserved, non-github never falls
  back).
- Existing clone/timeout/auth/local-zip suites: 57/57 total.
- desktop `tsc --noEmit`, touched-file eslint: clean.
