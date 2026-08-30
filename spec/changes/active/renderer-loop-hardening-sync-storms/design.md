# Design — Renderer loop hardening and sync storm reduction

## Approach

- **`PluginAgentTargetPicker`**: an `appliedInitialTargetsSignatureRef`
  stores the sorted, filtered effective target id signature; the init
  effect applies only when the signature changes, and resets to `null`
  when `isOpen` turns false (reopen reapplies).
- **`EditPromptModal`**: the same pattern via `appliedFormSignatureRef`,
  with the signature built from `prompt?.id`, `prompt?.updatedAt`, and the
  `createPromptFormData` output (fully serializable, deterministic key
  order). A real remote edit bumps `updatedAt`, so the reset still fires
  when the underlying prompt changes.
- **`PromptTableView` / `PromptKanbanView`**: a `requestedDetailIdsRef`
  (`Set<string>`) marks ids already requested this mount; ids whose detail
  never reaches the cache are not re-requested. `currentPrompts` in the
  table view is now `useMemo`-stable on `[tablePromptNodes, startIndex,
  endIndex]`.
- **`renderer-persistence.ts`**: `extractSettingsDiffState` filters
  `VOLATILE_SETTINGS_DIFF_FIELDS` (`settingsUpdatedAt`) before the JSON
  diff; the `replaceSettings` payload remains the full non-function state
  via `extractSettingsState`, so the timestamp still persists with every
  real change.

## Affected modules

- `apps/desktop/src/renderer/components/plugin/PluginAgentTargetPicker.tsx`
- `apps/desktop/src/renderer/components/prompt/EditPromptModal.tsx`
- `apps/desktop/src/renderer/components/prompt/PromptTableView.tsx`
- `apps/desktop/src/renderer/components/prompt/PromptKanbanView.tsx`
- `apps/desktop/src/renderer/services/renderer-persistence.ts`

## Tradeoffs / considered and deferred

- Store-level negative caching of `getPromptDetail` (persisting null
  placeholders) was rejected: it ripples the cache type through every
  consumer and changes retry semantics for transient IPC failures; the
  per-mount ref achieves the same IPC bound locally.
- The broader subscription-storm amplifiers (whole-store `useSettingsStore()`
  subscriptions in 13 settings components; zustand persist writing
  localStorage on every set) are recorded as follow-ups; they are bounded
  performance waste, not loops, and fixing them means a wide selector
  refactor that deserves its own change.
- `useSmoothStream.ts` is dead code with a loop-prone `[renderLoop]` dep
  shape if ever revived; deletion is a follow-up cleanup, not shipped here.

## Verification

- Test-first: 5 new failing tests (picker selection preservation, modal
  edit preservation, table prefetch dedup, settings volatile diff) all
  failed before the fixes and pass after.
- Full desktop suite: 639 files / 5740 tests green; typecheck + lint clean.
