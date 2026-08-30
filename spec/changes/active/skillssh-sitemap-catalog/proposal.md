# Proposal — skills.sh sitemap catalog

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-CAT-001` (skills.sh search spans the full public
  directory, not one leaderboard page), `FR-CAT-002` (detail metadata prefers
  structured JSON-LD when upstream provides it).
- Exit condition: a skills.sh store search returns matches from across the
  ~20k-entry directory; detail parsing uses JSON-LD description; suites
  green.

## Why

The skills.sh store source currently enumerates only leaderboard-page links
(tens of entries per filter), so store search filters a tiny slice of the
directory. Upstream publishes a public sitemap index whose two skills
sitemaps enumerate ~20,000 skill detail paths, and detail pages embed
JSON-LD `SoftwareApplication` structured data (name, description, install
count) that survives layout changes. Verified live 2026-08-30.

## Scope

- Parse the sitemap index and skills sitemaps into catalog entries
  (same shape as leaderboard entries).
- Store search merges leaderboard matches with catalog matches
  (dedupe by detail path; leaderboard order first).
- Catalog cache: in-memory with a 24h TTL; manual refresh clears it.
- `parseSkillsShDetail` description precedence: Summary section → JSON-LD →
  meta description → frontmatter → generic.

## Non-goals

- No persistent (cross-restart) catalog cache in this change; the two sitemap
  fetches (~1.7 MB) are acceptable per session. A main-process file cache is
  recorded as a follow-up if startup traffic becomes a concern.
- No change to install/update semantics.

## Risks

- Sitemap content may include non-skill pages; parsing filters by the exact
  `/{owner}/{repo}/{skill}` detail-path pattern.

## Rollback

Revert the commit; the feature is additive to the existing skills.sh sync.
