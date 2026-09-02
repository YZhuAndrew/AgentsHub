# Implementation — skills.sh sitemap catalog

## What shipped

- `skills-sh-store.ts`: `parseSkillsShSitemapIndex` (skills sitemap URLs
  only), `parseSkillsShCatalogPaths` (detail-path entries in the leaderboard
  entry shape, deduped, `detailUrl` normalized to the canonical non-www
  base), `mergeSkillsShSearchResults` (leaderboard order first, dedupe by
  detail path), and `parseSkillsShJsonLd` (SoftwareApplication block:
  name + description, entity-decoded).
- `parseSkillsShDetail` description precedence: Summary section → JSON-LD →
  meta description → frontmatter → generic; the parse gate accepts pages
  that only carry JSON-LD.
- `store-remote-sync.ts`: skills.sh search merges catalog matches with
  leaderboard matches; catalog is fetched from the sitemap index and cached
  in memory with a 24h TTL, cleared on manual refresh; catalog fetch failure
  degrades to leaderboard-only search (never fails the search).
- Live verification (2026-08-30): sitemap index parses to 2 skills
  sitemaps; sitemap-skills-1.xml parses to 10,000 entries with correct
  owner/repo/skill shapes.

## Verification

- `skills-sh-store.test.ts`: 24/24 (6 new: sitemap index, catalog paths,
  merge, JSON-LD extraction, JSON-LD precedence, plus existing meta
  fallbacks).
- Related store suites: 40/40; desktop `tsc --noEmit`, touched-file eslint:
  clean.

## Follow-ups

- Persistent (main-process file) catalog cache if startup traffic becomes a
  concern; currently per-session in memory.
