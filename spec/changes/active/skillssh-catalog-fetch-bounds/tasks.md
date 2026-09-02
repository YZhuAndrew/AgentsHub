# Tasks / Implementation — skills.sh catalog fetch bounds

- [x] Tests-first: `skills-sh-catalog-fetch.test.ts` — in-flight peak ≤ 4
      with gated pages (red: old implementation peaked at page count),
      failed-page skip, index-failure propagation
- [x] Extract `fetchSkillsShCatalogEntries(fetchPage)` +
      `runWithConcurrency`; hook consumes it
- [x] Detail cache cap (`SKILLS_SH_DETAIL_CACHE_MAX_ENTRIES = 500`,
      coarse clear; documented rationale: no dedicated unit test —
      defensive constant beside the equally untested index cache;
      component-path cost outweighs the risk)
- [x] Suites: skills.sh suites 64/64 green; typecheck + eslint clean
