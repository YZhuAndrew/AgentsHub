# Proposal — Canonical workspace fingerprint stability (sync feedback loop)

## Phase And Status

- Phase: implement
- Status: implemented (user-verified pending)
- Primary requirement: `FR-SKILL-002` (opening a skill detail page must not
  mutate the skill repeatedly)
- Exit condition: opening the archify detail page no longer republishes the
  bundle; fingerprints are stable across hydration cycles; suites green.

## Why

Field evidence (macOS sample + DB row diff + manifest diff on the 0.8.4 local
build): opening a canonical skill's detail page pegged the main process CPU
(33–91%, system-wide jank). Root cause is a three-way feedback loop:

1. `SkillFullDetailPage` auto-runs `syncSkillFromRepo` on mount; the effect
   depends on `selectedSkill.updated_at`.
2. Main-process sync computes `computeRepoDirectoryFingerprint(workspace)`.
   The hydrated canonical workspace contains `.canonical-bundle-hash`
   (content = bundle contentHash). The shared ignore list
   (`shouldIgnoreSkillDirectoryEntry`) did not exclude it.
3. Any detected difference republished the bundle (new `skill.json`
   `updatedAt`, revision+1) and bumped the DB row `updated_at`; hydration then
   rewrote the marker with the new contentHash, so the next sync always saw a
   new fingerprint. Revision counter burned past 1400 on the affected skill;
   for large packages (archify: 166 files / 6.7 MB) every iteration hashed and
   republished the whole tree, freezing the system.

A second, latent defect surfaced while reproducing in vitest:
`buildPackageManifestEntrySync` used `entry.data instanceof Uint8Array`,
which is realm-fragile and dropped every entry in cross-realm test
environments (yielding the empty-string hash). Replaced with the
realm-independent `ArrayBuffer.isView`.

## Scope

- In scope:
  - `packages/shared/utils/skill-identity.ts`: ignore
    `.canonical-bundle-hash` in package directory scans.
  - `packages/shared/utils/skill-source-update.ts`: realm-safe binary check.
  - `SkillFullDetailPage`: auto repo-sync runs at most once per skill per
    mounted detail view (defense in depth).
  - Tests: shared predicate test; desktop fingerprint stability test with a
    real temp directory.
- Out of scope:
  - One-time reconciliation cost: the first sync after the fix stores a
    marker-free fingerprint (single republish), then stabilizes.
  - The inflated revision counter on affected skills (harmless monotonic
    number).

## Risks

- Skills whose stored fingerprint included the marker see one final
  fingerprint change on the first post-fix sync; update-baseline comparisons
  become more correct afterwards (remote baselines never contained the
  marker).

## Rollback Thinking

Revert the ignore-list entry, the isView check, and the renderer guard.
No schema or persisted-format change; fingerprints re-stabilize on revert
only if the marker is re-included, which restores the loop.
