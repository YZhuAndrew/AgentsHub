# Design — Skill install-status batch reuse

## Approach

- `readPlatformActivationState` stays the single reader.
- New exported helper `prefetchPlatformActivationStates(): Promise<Map<string, PlatformActivationMap>>`
  reads every supported platform's state file once.
- `isPlatformActivationCurrent(platform, skill, states?)` and the two status
  functions accept an optional `states` map; when provided, lookups come from
  the map (no I/O); when absent, behavior is unchanged (fresh read).
- The batch IPC handler (`SKILL_GET_MD_INSTALL_STATUS_BATCH`) prefetches once
  and passes the map into every per-skill call.

## Affected modules

- `apps/desktop/src/main/services/skill-installer-platform.ts`
- `apps/desktop/src/main/ipc/skill/platform-handlers.ts`
- `apps/desktop/tests/unit/main/skill-installer-platform.test.ts`
  (or nearest existing suite covering these functions)

## Tradeoffs

- Optional-parameter threading keeps the public signatures backward
  compatible; no caching lifetime to reason about (map lives for one batch).

## Verification

- Unit test: batch of 3 skills reads each platform state exactly once.
- Unit test: status results identical with and without prefetched map.
- Full desktop suite green.
