# Implementation: rule-source-symlink-follow

## What shipped (2026-09-09)

- `apps/desktop/src/main/services/canonical-storage-projector.ts` —
  `readOptionalRuleFile` now follows symlinks to regular files (size limit
  applied to the resolved target); dangling symlinks read as missing and
  feed the existing `target-missing` reconcile paths; symlink cycles still
  fail loudly. Reads remain copy-only; nothing is ever written through a
  link (the deploy side already writes through symlinks via
  `writeTargetRule`'s plain `writeFile`).
- `apps/desktop/tests/unit/main/canonical-storage-projector.test.ts` — two
  regression tests: staging a rule whose target is a symlink to a shared
  vault file succeeds (and the link is preserved); a dangling symlinked
  target exercises the placeholder-skip path instead of failing. Both
  reproduced the production error (`Canonical Rule source is invalid`)
  before the fix.

Verification: projector suite 16/16, canonical self-heal + startup suites
16/16, desktop `tsc --noEmit` clean, ESLint clean on touched files.

## Real-data verification

A temporary one-off test (deleted after the run) projected the LIVE
database — whose `rules` rows include the two `project:*` records with
`target_path` pointing at the iCloud vault symlink
(`~/Library/Mobile Documents/iCloud~md~obsidian/Documents/YZhuVault/AGENTS.md
→ .claude/CLAUDE.md`) — through `projectCanonicalStorageShadow`. Staging
completed with `domainCounts.rules = 21`; this is the exact read that made
`repairCanonicalStorageFromPromptWorkspace` fail twice during the
2026-09-09 recovery attempts.

## Context recorded during analysis

- Normal startup reconcile never trips on this symlink because canonical
  rule bundles (`data/rules/<id>/rule.json`) do not carry `target_path` —
  deployment targets are runtime state, restored into DB rows only when a
  full repair re-reads the source database. That is why the failure
  surfaced only in the repair path.
- Internal canonical payload readers (skill package collector,
  `rule-resource-schema.readText`, container metadata) intentionally stay
  strict: they guard manifest-pinned bundle integrity, unlike external
  agent-shared rule sources.
