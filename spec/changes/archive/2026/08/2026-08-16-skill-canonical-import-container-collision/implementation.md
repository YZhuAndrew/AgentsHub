# Implementation

## Status

Implemented and verified.

## What Shipped

- `packages/core/src/runtime-paths.ts#getSkillsDir()`: under
  `canonical-files` local authority the managed Skill container root now
  resolves to `<root>/cache/skill-containers` (mirroring the existing
  `getRulesDir()` → `cache/rules-workspace` pattern). Under
  `database-catalog` authority and legacy layouts the previous
  `skillsPath` resolution is unchanged.
- No other code changes: every container-path helper
  (`getManagedContainerPathFromInstanceKey`, `getLocalRepoPath*`,
  `isManagedRepoPath`, `ensureManagedVariantContainer`,
  `getSkillsDirAccessor` consumers including
  `skill-package-lifecycle-desktop.hasValidRecoveryPaths`) derives from
  `getSkillsDir()` and follows the redirect automatically.

## Root Cause (reproduced)

Field failure on v0.8.3: `DATABASE_FINALIZE_FAILED — resource bundle
contains undeclared directory: .prompthub` on every Git-package import.

Stack (captured by instrumenting `resource-bundle.ts` against a copy of the
user's real data):

```
inventoryBundle → readResourceBundle → readSkillResourceBundle
→ publishCanonicalSkill (line 93, pre-write current read)
→ CanonicalSkillDB.publish → mutate → finalizePackageInstall
→ SkillPackageLifecycleService.applyInstall
```

Sequence: the install lifecycle's legacy container machinery wrote the
variant container (`repo/` + `.prompthub/`) rooted at `getSkillsDir()` =
`data/skills`, which since the 2026-08-14 authority switch is also the
canonical skill bundle path (`data/skills/<encode(skillId)>`). The
id-keyed container and the bundle occupied the same directory;
`publishCanonicalSkill`'s strict inventory then rejected `.prompthub` and
the mutation rolled back. Any Git/ZIP package import failed the same way —
the earlier clone-timeout failures had masked this second defect until the
timeout fix let staging succeed.

## Tests

- `packages/core/tests/runtime-paths-skills-dir.test.ts` (TEST-001):
  database-catalog keeps `data/skills`; canonical-files redirects to
  `cache/skill-containers` and stays distinct from the bundle root.
- `apps/desktop/tests/unit/main/skill-canonical-install.test.ts` (TEST-002):
  full `remote-git` install lifecycle against a canonical-authority temp
  root (fixture-dir clone mock, safety scan disabled for hermeticity).
  Before the fix it failed with exactly the field error; after the fix it
  asserts: install completes, `data/skills/<id>` holds a clean bundle (no
  `.prompthub`, no `repo/`), the variant container materializes under
  `cache/skill-containers/<key>/repo`, and `local_repo_path` points at the
  hydrated `cache/skill-workspaces` projection.

## Deviations From Design

- None.

## Verification

- `packages/core` suite: 54 files / 518 tests passed; `tsc --noEmit` clean.
- `apps/desktop` suite: 620 files / 5537 tests passed; ESLint clean;
  `tsc --noEmit` clean.

## Stable Docs Sync

- `spec/knowledge/behavior/data-recovery.md`: documented that under
  canonical-files authority the managed Skill container root is
  `cache/skill-containers` and `data/skills` is bundle-only.

## Follow-ups

- None blocking. Pre-authority container remnants in `data/skills` (if any
  device skipped cleanup) are inert name-keyed directories and do not
  collide with uuid-keyed bundle paths.

> Shipped in AgentsHub v0.8.4 (release run 32708492490, promoted to latest on 2026-08-24).
