# Tasks — Renderer interaction jank reduction (batch 2)

- [x] Skill store: `skillPlatformStatusVersion` + bump action (types, slice
      state, platform actions)
- [x] Bump sites: store install/uninstall actions,
      `useSkillPlatform.batchInstall` / `uninstallFromPlatform`
- [x] `SkillManager` / `SkillListView`: signature+version dedupled batch
      fetch with ref-held key
- [x] `useSkillPlatform`: `forceDeployedRefresh` option; opens use TTL
- [x] Tests: install-status refresh contract (red-first), updated
      `skill-view-tags` stale-badge scenario
- [x] `SkillIndexView`: memoized card + stable id callbacks + isolated
      progress indicator + module-level date formatter
- [x] Tests: card memo bailout (red-first), existing index view suites green
- [x] MCP market: 300 ms trailing debounce with cancellation
- [x] Tests: debounce coalescing + tab-switch cancellation (red-first);
      updated `mcp-manager-store` timing
- [x] Suites: typecheck, eslint, prettier clean; full desktop suite run
- [x] Follow-up: whole-store subscriptions → useShallow field pickers in
      `usePluginManagerBindings` + `useMcpManagerBindings` (fields
      typecheck-driven; settings pages remain whole-store but are
      non-hot-path, acceptable)
- [x] Follow-up: stable per-list callbacks for `PromptCard` — card props
      take `(prompt|promptId, event)` and bind internally; virtualized rows
      pass parent refs; `handleSelectPrompt` reads selection via ref so its
      identity is stable across selection changes
- [x] Follow-up: `TopBarRulesSearch` selectRule keyed on the first result id
      (cursor reset stays keyed on the result set)
- [x] Follow-up: `highlightTerms` derived from a debounced query
      (200 ms trailing, empty query clears immediately)
- [x] Follow-up: delete dead `useSmoothStream.ts` + its test
