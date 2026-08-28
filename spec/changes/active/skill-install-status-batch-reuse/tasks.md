# Tasks — Skill install-status batch reuse

- [x] Add `prefetchPlatformActivationStates()` helper
- [x] Thread optional prefetched map through `isPlatformActivationCurrent` and the two per-skill status functions
- [x] Batch IPC handler prefetches once per invocation
- [x] Test: batch of 3 skills adds zero extra state reads
- [x] Test: identical results with and without prefetched map
- [x] desktop typecheck + lint clean
- [x] (extension) Row-virtualize SkillLibraryGallery (columns mirror
      auto-fill density; measureElement row heights; scroll resets on page change)
- [x] (extension) Remove card mount animation and content-visibility inline
      style (superseded by virtualization)
- [x] (extension) skill-gallery-virtualization.test.tsx: all cards render
      under the jsdom virtualizer mock; empty state renders no grid
- [x] (extension 2) useBackToTopVisibility: ref-guarded threshold flips;
      zero renders for same-state scroll events (use-back-to-top.test.tsx)
