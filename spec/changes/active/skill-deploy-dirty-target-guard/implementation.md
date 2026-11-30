# Implementation: skill-deploy-dirty-target-guard

## What shipped

- `apps/desktop/src/main/services/skill-deploy-target-guard.ts`: target
  classification (`absent | ours-symlink | unmodified-copy | modified-copy`)
  plus `computeDeployDirectoryFingerprint` (same primitives as
  `computeRepoDirectoryFingerprint`) and `parseInstallOverwriteOptions` IPC
  payload validation.
- Broken symlinks classify as `absent` (nothing user-owned behind them; avoids
  re-prompting after canonical-cache cleanups). Foreign symlinks, plain files,
  unreadable targets, and inspection errors classify as `modified-copy`
  (fail-safe: ask rather than clobber).
- `PlatformActivationRecord.deployedFingerprint` records the canonical
  fingerprint after each successful deploy; a target still matching it is
  treated as unmodified, so ordinary skill updates on copy targets stay
  silent.
- Guard wired into `installSkillMdSymlink` (covers copy fallback and the
  Cherry Studio forced-copy branch) and `installSkillMdForSkill`; Cherry
  Studio target resolution exported as `resolveCherryStudioSkillTargetDir`.
- `SkillPlatformInstallResult.dirtyTarget` + `SKILL_INSTALL_MD` /
  `SKILL_INSTALL_MD_SYMLINK` optional `options.overwriteDirtyTarget`
  (validated); preload `installMd` / `installMdSymlink` now return the result.
- Renderer: shared `useDeployDirtyOverwrite` confirm hook (reuses
  `ConfirmDialog`), `extractDeployDirtyTarget` runtime-tolerant extractor,
  batch `dirty` buckets in `use-skill-platform` and `skill-platform-sync`,
  and i18n keys in all 7 locales. Single installs prompt before overwriting;
  batch loops skip modified copies and report counts via warning toasts
  (no mid-batch prompts).

## Deviations from design

- Guard imports use `import * as fs from "fs/promises"` (not
  `node:fs/promises`): Vitest treats the two specifiers as distinct modules,
  and the desktop test suite mocks `"fs/promises"`.
- Legacy `skill:installMd` semantics: previously returned void, now returns
  `SkillPlatformInstallResult`; the rename flow in `crud-handlers.ts` ignores
  the return value, which means a rename redeploy skips (rather than
  clobbers) a modified copy at the new name — safe by design.

## Verification

- Targeted: `skill-deploy-target-guard` (17), `skill-deploy-guard-pipeline`
  (7, real fs), `use-deploy-dirty-overwrite` (5),
  `skill-installer-platform` (23), `skill-platform-sync`,
  `skill-agents-view`, `skill-quick-install` — all green.
- Full desktop suite: 682 files / 6,074 tests passed.
- `pnpm lint` (file-size gate + ESLint, 0 warnings) passed.

## Follow-ups

- Rename-flow redeploy currently skips dirty targets silently (no renderer
  surfacing); revisit if rename + dirty copy co-occurrence becomes common.
- Shared global target (`~/.agents/skills`) keeps its own
  `managed-modified` semantics; a future change could unify both guards on
  this module.
