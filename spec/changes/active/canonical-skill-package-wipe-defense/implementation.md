# Implementation: canonical-skill-package-wipe-defense

## What shipped (2026-09-09)

### Code fix

- `packages/core/src/canonical-skill-library.ts` — `publishCanonicalSkill`
  now carries over the current bundle's package payloads when the package
  source directory is missing or collectible-empty, instead of publishing an
  empty package through the whole-bundle swap. Intact sources behave exactly
  as before; genuinely package-less (DB-only) Skills still publish without
  `files/` payloads.
- `packages/core/tests/canonical-skill-db.test.ts` — four regression tests:
  vanished source directory, emptied source directory, stale
  `local_repo_path` self-heal after mutation, package-less skill preserved.
  All three wipe scenarios reproduced the incident (ENOENT on
  `files/SKILL.md`) before the fix and pass after it.

Verification: core suite 646/646, desktop canonical storage suites 30/30
(self-heal, projector, startup), `pnpm typecheck` clean in
`packages/core`.

### Data repair (one-time operation)

- `scripts/repair-canonical-skill-packages.mts` — reads each wiped bundle's
  manifest, stages restored payloads outside the bundle (the bundle reader
  rejects undeclared entries), republishes through
  `publishCanonicalEntries` + `materializeSkillResourceBundle` (journaled,
  atomic), then hydrates the cache workspace. Supports `--dry-run` and
  `--safety-point`; refuses to run while the desktop app is running.
- Executed 2026-09-10 ~10:05 with the app quit, after snapshotting
  `prompthub.db` (snapshot kept at `~/prompthub-db-pre-skill-repair-20260909.bak`,
  outside the data root on purpose).

Results: 196 bundles restored from the v0.8.4 safety point
(2026-09-02), 5 rebuilt lossily from the newest version `filesSnapshot`
(`qiaomu-mondo-poster-design`, `lezhiban-reminder`,
`convert-documents-to-markdown`, `z-video-downloader`, `bento-slides` —
text entries only; re-run "check update" on these to re-fetch full content
from their remote sources), 0 failed, 0 unrecoverable.

### Post-repair verification

- 272/272 bundles declare `files/` payloads in their manifests; 272/272
  cache workspaces hydrated with a root `SKILL.md`.
- After app relaunch: `catalog-rebuilt` → `bootstrap_workspace_ok`; all 272
  DB rows point at cache workspaces; `ai_categories` count (266) identical
  before/after the rebuild.
- oil-html verified end to end: bundle files tree, manifest entries,
  workspace, and corrected DB row.

## Deviations during execution

- The `prompthub.db` safety snapshot initially placed inside `data/` tripped
  the canonical prompt-graph inventory check on the next startup
  (`canonical graph file inventory count mismatch`), which routed the app
  into the full prompt-workspace repair path. That repair then failed on a
  pre-existing latent issue: a registered external rule source
  (`~/Library/Mobile Documents/iCloud~md~obsidian/Documents/YZhuVault/AGENTS.md`)
  is a symlink, which rule-source reading rejects. Moving the snapshot out of
  `data/` restored the normal startup path; the repaired bundles were never
  touched by the failed repair attempts. Lesson recorded: never leave
  free-floating files under the data root.

## Follow-ups (not in this change)

1. `canonical-storage-projector.ts` `collectSkills` keeps the same
   existsSync→[] pattern; its bundle-replacing publication only runs during
   authority (re-)establishment, which should get the same carry-over
   treatment in its own change.
2. The renderer wraps local snapshot validation failures as「来源暂时不可用」
   (remote source unavailable); the real cause should surface instead.
3. Resolved in `spec/changes/active/rule-source-symlink-follow/`: the iCloud
   symlink rule source that blocked full prompt-workspace repair now reads
   through symlinks to regular files (dangling links map to the existing
   target-missing semantics; cycles still fail loudly).
