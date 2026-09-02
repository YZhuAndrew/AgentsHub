# Implementation — Cherry Studio copy-only skill install

## What shipped

- `apps/desktop/src/main/services/cherry-studio-skill-platform.ts`
  - Removed `mode` from `CherryStudioPlatformOptions` and
    `symlinkSkillRepoToCherryStudio`; `installCherryStudioSkill` always copies
    the full package into `Data/Skills`.
  - Doc comment records the upstream evidence
    (`SkillService.reconcileLibraryToDb` unlinks managed-library symlinks and
    prunes their rows).
- `apps/desktop/src/main/services/skill-installer-platform.ts`
  - `installSkillMdSymlink` Cherry Studio branch performs the copy install and
    returns `{ requestedMode: "symlink", effectiveMode: "copy",
    fallbackReason: "Cherry Studio deletes symlinks from its managed skill
    library during reconcile" }`, which the renderer's existing copy-fallback
    pipeline (batch-deploy toast, `BatchSkillSyncFallback`) surfaces to the
    user. No renderer changes needed.

## Tests

- `cherry-studio-skill-platform.test.ts`
  - New upgrade-path test: a pre-existing symlink in `Data/Skills` (left by an
    older AgentsHub version) is replaced by a real copied directory while the
    registry row survives; the managed source is untouched.
  - Symlink-mode transition tests removed (mode no longer exists on the
    adapter API); the WAL fall-through test now asserts a real-directory copy.
- `skill-installer-platform.test.ts`
  - Symlink request on cherry-studio asserts a copy install (no
    `fs.symlink`), the adapter is called without a mode, and the exact
    fallback result shape.
  - The adapter-rejection fallback test was removed — the adapter no longer
    receives symlink requests.

## Verification

- Targeted: `cherry-studio-skill-platform` + `skill-installer-platform` +
  `skill-platform-sync` + `agent-session-cherry-studio`: 50/50 green.
- Full desktop unit suite: see tasks.md T5.
- `pnpm typecheck` and ESLint on the four touched files: clean.
- Upstream behavior confirmed from `CherryHQ/cherry-studio`
  `src/main/ai/skills/SkillService.ts` on 2026-09-02.

## Follow-ups

- None. Copy install, status, and uninstall paths are unchanged.
