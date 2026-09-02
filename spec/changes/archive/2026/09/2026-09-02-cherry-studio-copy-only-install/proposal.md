# Proposal — Cherry Studio copy-only skill install

## Why

Cherry Studio's skill library reconcile (upstream
`SkillService.reconcileLibraryToDb`) treats `Data/Skills` as an app-owned
managed library and **rejects symlinks on sight**: any symlinked entry is
`unlink`-ed during reconcile with a "Rejected symlink in managed skill
library" warning, and the orphaned catalog row is pruned on the same or next
pass. A symlink install therefore disappears silently the next time Cherry
Studio launches or opens its skills UI.

AgentsHub currently honors symlink requests for Cherry Studio
(`installSkillMdSymlink` → `installCherryStudioSkill({ mode: "symlink" })`),
producing an install that Cherry Studio destroys. The user observed exactly
this: "Cherry Studio 好像不支持软连接方式安装 skills".

## Scope

- `apps/desktop/src/main/services/cherry-studio-skill-platform.ts`: remove the
  symlink install mode; Cherry Studio installs are always real copies.
- `apps/desktop/src/main/services/skill-installer-platform.ts`:
  `installSkillMdSymlink` reports the copy fallback through the existing
  `SkillPlatformInstallResult` channel (`effectiveMode: "copy"` +
  `fallbackReason`) instead of claiming symlink success.
- Tests for both files.

## Expected outcome

- Symlink requests to Cherry Studio produce a real copied skill folder and a
  registry row that Cherry Studio's reconcile accepts and mirrors.
- The renderer's existing copy-fallback pipeline (batch dialog toast,
  `BatchSkillSyncFallback`) tells the user a copy was used and why.
- Copy-mode installs, status, and uninstall behavior are unchanged.

## Risks and rollback

- Users who specifically want live-linked skill content lose that option for
  Cherry Studio; this is not achievable — Cherry Studio deletes the links.
- Re-install after the update replaces an earlier symlink install with a copy
  (the copy path already `rm`s the existing target, symlinks included).
- Rollback: revert the two service files and their tests.

## Impacted user flows

- Symlink distribution to Cherry Studio now lands as a copy with a visible
  fallback notice instead of an install that vanishes on next Cherry Studio
  launch.
