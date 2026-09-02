# Proposal — Renderer interaction jank reduction (batch 2)

## Phase And Status

- Phase: implement
- Status: implemented for items 1/2/4 (see implementation.md); item 3
  (subscription cleanup) deferred with an explicit follow-up list
- Primary requirement: `FR-SMOOTH-001` (see `specs/renderer/spec.md`)

## Why

The renderer audit found three interaction paths doing disproportionate
work per keystroke or per unrelated store write:

1. **Install-status scan storm.** `SkillManager` and `SkillListView` keyed
   their `skill:getMdInstallStatusBatch` effects on the `skills` array
   identity. Every favorite toggle, tag edit, or analysis write replaces
   that array, re-running a main-process scan of roughly 38 platform file
   checks per skill across the whole library. Bulk actions (batch
   favorite/tag/delete) issued one store write per skill, multiplying the
   storm, and opening a skill detail additionally forced a full-library
   deployed-status refresh.
2. **Skill index grid render cost.** `SkillIndexView` cards were unmemoized
   with inline closures, built an `Intl.DateTimeFormat` per card per
   render, and the whole grid re-rendered on every analysis progress tick.
3. **MCP market keystroke fetches.** `useMcpMarketSourceLoading` fired
   `loadMarketSource` on every `searchQuery` change; remote market sources
   key their fetch cache per query, so every character was a cache miss and
   a network request through the main process.

## Scope

- In scope (landed):
  - Skill store: `skillPlatformStatusVersion` counter +
    `bumpSkillPlatformStatusVersion` action; platform install/uninstall
    completions bump it.
  - List-level install-status effects key on a stable skill-id signature
    plus the version; identity churn with unchanged membership reuses
    cached statuses.
  - Detail-view opens use the deployed-status TTL; only install/uninstall
    mutations force the full-library deployed refresh.
  - `SkillIndexView`: memoized `SkillIndexCard` with id-based stable
    callbacks, module-level date formatter, and an isolated
    `AnalysisProgressIndicator` subscriber.
  - MCP market loading trails a 300 ms debounce; pending loads cancel on
    query/tab changes.
- Deferred (follow-up, recorded in tasks.md):
  - Whole-store subscriptions (`usePluginStore()` / `useMcpStore()` /
    ~13 settings pages) → field selectors or `useShallow`.
  - `PromptCard` memo defeated by inline closures
    (`PromptVirtualizedRows.tsx`).
  - Rules search per-keystroke `selectRule` IPC.
  - Detail-pane markdown re-parse per search keystroke via
    `highlightTerms`.
  - Deleting the dead `useSmoothStream.ts`.

## Risks

- Install-status badges now refresh on membership changes or
  install/uninstall completions, not on unrelated writes; external
  filesystem changes outside app flows appear on the next membership
  change or app restart (same trust boundary as before).
- The MCP debounce delays remote market search results by 300 ms after the
  last keystroke; official sources and cached queries were already
  synchronous paths.

## Rollback Thinking

Revert the per-file changes; no persisted-data or schema changes. The
store version field is session-only and additive.
