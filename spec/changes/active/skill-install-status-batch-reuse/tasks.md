# Tasks — Skill install-status batch reuse

- [x] Add `prefetchPlatformActivationStates()` helper
- [x] Thread optional prefetched map through `isPlatformActivationCurrent` and the two per-skill status functions
- [x] Batch IPC handler prefetches once per invocation
- [x] Test: batch of 3 skills adds zero extra state reads
- [x] Test: identical results with and without prefetched map
- [x] desktop typecheck + lint clean
