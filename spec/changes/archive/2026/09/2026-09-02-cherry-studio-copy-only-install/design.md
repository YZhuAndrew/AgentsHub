# Design — Cherry Studio copy-only skill install

## Evidence

Upstream `CherryHQ/cherry-studio` `src/main/ai/skills/SkillService.ts`,
`reconcileLibraryToDb` (reconcile runs on skill-UI open / startup):

```ts
if (entry.isSymbolicLink()) {
  logger.warn('Rejected symlink in managed skill library', { folderName: entry.name })
  await fs.promises.unlink(path.join(storageRoot, entry.name))
  continue
}
```

Symlinked skill folders are deleted and their rows pruned, so symlink installs
cannot survive any Cherry Studio session. The discovery scanner
(`findAllSkillDirectories`) tolerates symlinks, but the managed library
reconcile — which owns `Data/Skills` — does not.

## Affected modules

- `cherry-studio-skill-platform.ts`: drop `mode` from
  `CherryStudioPlatformOptions`, remove `symlinkSkillRepoToCherryStudio`,
  `installCherryStudioSkill` always copies.
- `skill-installer-platform.ts`: the Cherry Studio branch of
  `installSkillMdSymlink` calls the copy install and returns the standard
  fallback result. Renderer fallback pipelines (`isCopyFallback` in
  `skill-platform-sync.ts` and `use-skill-platform.ts`, batch-deploy toast)
  already consume this shape — no renderer changes.

## Test plan

- `cherry-studio-skill-platform.test.ts`: replace the three symlink-mode
  transition tests with (1) an upgrade test — a pre-existing symlink target is
  replaced by a real copied directory while the DB row survives; symlink-mode
  calls are gone from the API surface. (2) copy install keeps reporting status
  through the normal paths (already covered).
- `skill-installer-platform.test.ts`: symlink request on cherry-studio returns
  `requestedMode: "symlink"`, `effectiveMode: "copy"`, non-empty
  `fallbackReason`, and the on-disk folder is not a symlink.

Verification: targeted files, then desktop unit suite, lint, typecheck.

## Tradeoffs

- Cherry Studio loses live-linked content updates; re-distribute to refresh.
  There is no symlink variant Cherry Studio will keep, so no alternative
  exists.
