# Design — Renderer interaction jank reduction (batch 2)

## Install-status invalidation

- `skill-install-status.ts` provides `computeSkillIdSignature` (sorted
  unique ids joined) — the membership half of the fetch key.
- The skill store owns the invalidation half: `skillPlatformStatusVersion`
  (session-only, starts at 0) and `bumpSkillPlatformStatusVersion`.
- Bump sites: store `installToPlatform` / `uninstallFromPlatform`
  success paths, `useSkillPlatform.batchInstall` (when `successCount > 0`),
  and `useSkillPlatform.uninstallFromPlatform`. Detail-view opens do not
  bump.
- `SkillManager` / `SkillListView` keep their effect dependency on
  `skills` (for correctness on any change) but short-circuit on a
  `signature|version` key held in a ref, resetting it when the guard branch
  (no capability / empty list) runs so transitions always refetch.
- `useSkillPlatform.refreshInstallStatus` gained a
  `forceDeployedRefresh` option: opens pass nothing (TTL applies),
  mutation paths force.

## Index grid

- `SkillIndexCard = memo(...)` takes `onOpen`/`onEdit` as `(skillId) => void`;
  the view builds them with `useCallback`, reading skills through a ref so
  array churn cannot churn the callbacks. `setSkillAnalysis` replaces only
  the changed skill object, so unaffected cards bail.
- The view selects `analysisProgress.running` (boolean — flips only on
  run start/end); the bar and label moved into `AnalysisProgressIndicator`,
  which alone subscribes to the progress object.
- `Intl.DateTimeFormat` is created once per process (system locale cannot
  change within a process).

## MCP market debounce

- `useMcpMarketSourceLoading` schedules `loadMarketSource` via
  `setTimeout(…, MCP_MARKET_SEARCH_DEBOUNCE_MS = 300)` and clears it on
  dependency change/unmount. In-flight result staleness is already guarded
  inside the store (`latest.searchQuery.trim() !== query`), and per-query
  cache entries make repeat queries cheap once loaded.

## Test plan

- `skill-install-status-refresh.test.tsx`: identity churn does not refetch;
  membership change refetches with the new id list; version bump refetches;
  bump increments state.
- `skill-view-tags.test.tsx` (updated): churn does not refresh a stale
  badge; version bump does — pins the new contract on the old scenario.
- `skill-index-card-memo.test.tsx`: memo bailout observed by counting
  `getSkillAnalysisCategories` invocations (the card's own render work);
  identical props → no second call, changed skill object → re-render with
  updated summary.
- `mcp-market-search-debounce.test.tsx` (fake timers): rapid keystrokes
  coalesce to one call with the final query; tab switch cancels the pending
  load.
- `mcp-manager-store.test.tsx` (updated): deterministic debounce window
  wait before asserting remote catalog loading state.

## Deferred follow-ups (next batch)

Recorded with file references in tasks.md: whole-store subscriptions
(`usePluginManagerBindings`, `useMcpManagerBindings`, ~13 settings
components) → `useShallow`; `PromptCard` inline closures in
`PromptVirtualizedRows.tsx:96-106`; `TopBarRulesSearch` per-keystroke
`selectRule` IPC; `highlightTerms` re-parsing the detail markdown per
keystroke; deleting dead `useSmoothStream.ts`.
