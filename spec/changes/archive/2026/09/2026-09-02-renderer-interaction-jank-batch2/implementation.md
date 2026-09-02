# Implementation — Renderer interaction jank reduction (batch 2)

## Shipped

- `stores/skill/skill-store-types.ts`, `skill-library-slice.ts`,
  `skill-library-actions.ts`: `skillPlatformStatusVersion` state (init 0) +
  `bumpSkillPlatformStatusVersion`; store-level `installToPlatform` /
  `uninstallFromPlatform` bump on success.
- `components/skill/skill-install-status.ts` (new):
  `computeSkillIdSignature`.
- `components/skill/SkillManager.tsx` and `SkillListView.tsx`: batch
  install-status effects short-circuit on a
  `<id-signature>|<version>` key (ref-held, reset in guard branches);
  version subscribed per-selector.
- `components/skill/use-skill-platform.ts`:
  `refreshInstallStatus(targetSkillId, { forceDeployedRefresh })`;
  `batchInstall` bumps the version when any platform succeeded;
  `uninstallFromPlatform` bumps after success; detail-open refresh uses the
  deployed-status TTL.
- `components/skill/SkillIndexView.tsx`: exported `SkillIndexCard = memo`
  with `(skillId) => void` callbacks; view-level `handleOpenSkill` /
  `handleEditSkill` are `useCallback`-stable via a skills ref; view selects
  `analysisProgress.running` only; new `AnalysisProgressIndicator` owns the
  per-tick subscription; single module-level `Intl.DateTimeFormat`.
- `components/mcp/useMcpManagerLifecycle.ts`:
  `useMcpMarketSourceLoading` trails `MCP_MARKET_SEARCH_DEBOUNCE_MS` (300)
  and cancels on dependency change; exported for direct testing.

## Verification

- New tests (all confirmed red against the pre-change behavior before
  landing):
  - `tests/unit/components/skill-install-status-refresh.test.tsx` (2)
  - `tests/unit/components/skill-index-card-memo.test.tsx` (1)
  - `tests/unit/components/mcp-market-search-debounce.test.tsx` (2)
- Updated tests pinning the new contracts:
  - `skill-view-tags.test.tsx` stale-badge scenario now asserts churn does
    not refresh and a version bump does.
  - `mcp-manager-store.test.tsx` remote-catalog test waits the debounce
    window explicitly.
- Regression suites green: skill list/store/platform/index-view suites,
  MCP manager suites (5 files / 56 tests), desktop typecheck, eslint,
  prettier; full desktop suite re-run recorded in the session note.

## Notes

- Red-state for the debounce test was established by construction: the
  pre-change effect called `loadMarketSource` synchronously on mount and on
  every `searchQuery` change, so the test's first
  `expect(loadMarketSource).not.toHaveBeenCalled()` after 250 ms cannot
  pass against it.
- The install-status storm's worst case (bulk favorite/tag/delete issuing
  one full-library scan per item) is eliminated by the signature dedup
  alone; bulk actions still write per item, which only costs renderer
  re-renders, not filesystem scans.

## Follow-up wave (same change, landed after first verification)

- `layout/prompt-list-types.ts` + `PromptListCard.tsx` +
  `PromptVirtualizedRows.tsx`: `PromptCardProps` callbacks now take the
  bound prompt/promptId (`onSelect(prompt, event)`,
  `onDragStart(event, promptId)`, `onToggleCollapse(promptId)`, …); the
  memoized card performs per-row binding internally and the virtualized
  rows pass the stable parent handler references straight through.
  `usePromptSelectionAction` reads the live selection through a ref so its
  identity no longer changes per selection (behavior unchanged: state is
  read at call time). Tests: `prompt-card-binding.test.tsx` (binding +
  keyboard activation, red-first).
- `layout/TopBarRulesSearch.tsx`: the `selectRule` effect keys on the
  first result id instead of the filtered array identity, so narrowing the
  query while the top match is unchanged no longer fires a per-keystroke
  IPC; cursor reset stays on the result set. Tests:
  `topbar-rules-search.test.tsx` (red-first).
- `layout/usePromptWorkspaceDerived.tsx`: exported
  `useDebouncedHighlightQuery` (200 ms trailing; empty query clears
  immediately) and derives `highlightTerms` from it, bounding detail
  markdown re-parse rate while typing. Tests:
  `prompt-highlight-debounce.test.tsx`.
- Deleted dead code `hooks/useSmoothStream.ts` + its test (production
  references: none).
- `usePluginManagerBindings` / `useMcpManagerBindings`: replaced
  whole-store `useXxxStore()` with `useShallow` field pickers so
  background store writes no longer re-render the entire manager pages.
  Field lists were typecheck-driven (dot-grep missed destructured
  consumers; `marketSources` etc. surfaced only through TS2339). Settings
  pages keep whole-store subscribes (non-hot-path; acceptable residual).

## Follow-up verification

- typecheck clean; eslint clean; prettier applied; store suites 334/334;
  MCP suites 62/62; prompt/rules suites green; full desktop suite
  re-run recorded in the session note.
