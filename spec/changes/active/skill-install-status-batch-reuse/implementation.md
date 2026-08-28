# Implementation — Skill install-status batch reuse

## Shipped (working tree, pending commit approval)

- `prefetchPlatformActivationStates()` reads each supported platform's
  activation state file once.
- `getSkillMdInstallStatusForSkill` / `getSkillMdInstallStatusDetailsForSkill`
  accept an optional prefetched state map; semantics without it unchanged.
- `skill:getMdInstallStatusBatch` prefetches once per invocation, eliminating
  N skills × 38 platforms redundant file reads per Skills page visit.

## Verification

- `pnpm test -- tests/unit/main/skill-installer-platform.test.ts --run`: 24 passed
  (includes: batch adds zero extra state reads; results identical with and
  without the prefetched map)
- `pnpm typecheck`: passed; `pnpm lint`: 0 warnings
- Full desktop suite: 636 files / 5728 tests passed

## Notes

- Post-merge state: upstream's canonical pipeline made the legacy
  `cache/skill-containers` redirect path ephemeral; the canonical-install
  test now asserts the no-leftover invariant instead of a persistent
  container (merged-behavior alignment, separate test commit).

## Extension: gallery virtualization (field follow-up)

Field testing on the merged build still showed scroll jank in the gallery:
the view mounted every card of the current page (user runs page size 100)
and replayed `animate-in` entry animations whenever rows remounted.
`SkillLibraryGallery` now row-virtualizes with `@tanstack/react-virtual`
(the only sanctioned long-list pattern per the desktop frontend performance
architecture): column count mirrors the previous CSS auto-fill density from
container width via ResizeObserver, row heights use `measureElement`, the
scroll container lives inside the gallery, and card mount animations were
removed (replayed animations on scroll re-entry made jank worse, not
better). The now-redundant `contentVisibility`/`containIntrinsicSize` inline
style on cards was dropped.

Verification: desktop typecheck + lint clean;
`skill-gallery-card` / `skill-i18n-manager` / `skill-view-tags` /
`skill-manager-utils` suites green; new
`skill-gallery-virtualization.test.tsx` green; full desktop suite re-run
pending in this change entry.
