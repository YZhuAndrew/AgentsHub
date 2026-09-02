# Spec Delta — Renderer (skills.sh catalog bounds)

## ADDED Requirements

### FR-SSHCAT-001: Bounded skills.sh directory refresh

**Requirement:** Sitemap page fetches during a skills.sh catalog refresh
must run through a concurrency limit of 4; failed pages are skipped and
index failures surface through the existing fallback path. The detail
cache must be bounded (500 entries, coarse clear on overflow).

**Scenario: catalog refresh**

- **WHEN** the sitemap index references N pages (N > 4)
- **THEN** at most 4 page requests are in flight at any moment, and all
  N pages are eventually fetched

**Scenario: page failure**

- **WHEN** a page fetch rejects or returns null
- **THEN** the remaining pages still aggregate and the failed page is
  skipped
