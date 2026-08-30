# Spec Delta — Skills / skills.sh Catalog

## Added Requirements

### FR-CAT-001: Full-directory search

- The skills.sh store source MUST enumerate the public sitemap index
  (`/sitemap.xml` → `sitemap-skills-*.xml`) and expose those detail paths as
  searchable catalog entries alongside leaderboard entries.
- Catalog fetches MUST be cached in memory with a 24h TTL and cleared on
  explicit store refresh; a failed catalog fetch MUST NOT fail the search —
  leaderboard results still apply.
- Search results MUST dedupe by detail path, leaderboard matches first.

### FR-CAT-002: JSON-LD detail metadata

- `parseSkillsShDetail` MUST extract the `SoftwareApplication` JSON-LD block
  and use its description with precedence: Summary section → JSON-LD → meta
  description → frontmatter → generic fallback.

#### Scenarios

- Given a query matching only a catalog (non-leaderboard) entry, when the
  store search runs, then the entry appears and hydrates from its detail
  page.
- Given a detail page with JSON-LD and a meta description, when parsed, then
  the JSON-LD description wins.
- Given the catalog fetch fails, when the store search runs, then
  leaderboard results are returned without an error.
