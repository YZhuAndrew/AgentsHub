# Proposal: canonical-skill-package-wipe-defense

## Why

On 2026-09-06, 201 of 272 canonical Skill bundles lost their entire `files/`
package payload. Users saw two symptoms: Skill file panels went empty, and
Skill updates failed with the misleading toast「来源暂时不可用」, whose real
cause was `skill:getLocalPackageSnapshot` rejecting the now-missing local
package ("Skill package must contain a regular root SKILL.md file"). This is a
recurrence of the 2026-09-02 projection-loss incident whose structural cause
remained unfixed.

Root cause chain (all confirmed in code and on-disk state):

1. `collectPackageFiles` in `packages/core/src/canonical-skill-library.ts`
   silently returns `[]` when the package source directory does not exist.
2. `publishCanonicalSkill` publishes bundles via a whole-directory swap
   (stage → prior → rename), so an empty package list permanently removes
   `files/` from the canonical bundle.
3. The wipe is sticky: once a bundle has zero package payloads,
   `hydrateCanonicalSkillWorkspace` returns null, `local_repo_path` is never
   re-hydrated, and every later mutation republishes the empty package again.

The trigger was a stale/missing package source path (cache workspace or
bundle-internal path that did not resolve) meeting the first mutation after a
`catalog-rebuilt` startup swap on 2026-09-06.

## Scope

- In scope: carry-over guard in `publishCanonicalSkill` so a missing or
  emptied package source can never erase an existing canonical package
  payload; regression tests; one-time data repair restoring the 201 wiped
  `files/` trees from the v0.8.4 upgrade safety point (2026-09-02).
- Out of scope (recorded, not fixed here): projector
  (`canonical-storage-projector.ts`) carries the same existsSync→[] pattern
  but its publication only replaces bundles during authority
  (re-)establishment, which is guarded by recovery artifacts; the renderer
  wraps local snapshot validation errors as「来源暂时不可用」, which is
  misleading and should surface the real cause (follow-up UX change).

## Risks

- Carry-over publishes read file bytes from the current bundle before the
  swap; `publishCanonicalEntries` calls `prepare(stagePath)` before renaming,
  so the source bytes are intact. The existing `packageSourcePath === null`
  branch already relies on this ordering.
- Data repair writes into the live user data directory; it must run only while
  the desktop app is fully quit, and only for bundles whose `files/` is
  missing.

## Rollback

The code guard is a pure fallback: when the source directory is intact,
behavior is byte-identical to before. The data repair only adds `files/`
trees (and consequent manifest regeneration) for bundles that had none;
the pre-repair state remains recoverable from the same safety point.
