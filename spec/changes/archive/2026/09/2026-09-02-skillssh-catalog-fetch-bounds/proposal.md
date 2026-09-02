# Proposal — skills.sh catalog fetch bounds

## Phase And Status

- Phase: implement
- Status: implemented
- Primary requirement: `FR-SSHCAT-001` (see `specs/renderer/spec.md`)

## Why

`loadSkillsShCatalog` fetched the sitemap index and then opened every
page at once via `Promise.all`. The upstream index can reference dozens
of pages, so one refresh (per 24 h TTL expiry, on search) hammers the
main-process `skill:fetchRemoteContent` path with unbounded parallel
requests — each request is bounded (10 MB cap, timeouts) but the fan-out
was not. Additionally, the skills.sh detail cache (`Map`) grew for the
lifetime of the hook without any eviction, including cached `null`
failures.

## Scope

- New exported pure helper `fetchSkillsShCatalogEntries(fetchPage)`:
  index + limited-concurrency page fetches (reuses the existing
  `runWithConcurrency` / `SKILLS_SH_CONCURRENCY = 4` used for detail
  pages); failed pages resolve to `null` and are skipped; index failures
  propagate to the existing catch.
- Detail cache capped at `SKILLS_SH_DETAIL_CACHE_MAX_ENTRIES` (500) with
  a coarse clear before insert (failed `null` entries stay for retry
  dedup but are released by the clear).
- Out of scope: the per-filter-key leaderboard index cache (bounded by
  the fixed filter-key set).

## Risks

- Sitemap refresh takes at most 4× the single-page latency instead of
  full-parallel — acceptable for a day-scale background refresh.

## Rollback Thinking

Revert to the inline `Promise.all` fetch and uncached-size Map; no data
or contract changes.
