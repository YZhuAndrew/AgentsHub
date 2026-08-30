# Implementation — Renderer loop hardening and sync storm reduction

## Shipped (2026-08-29)

- `PluginAgentTargetPicker`: content-signature guard on the
  `initialTargetIds` init effect (breaks the latent inline-array effect →
  setState loop and stops selection resets on parent re-renders).
- `EditPromptModal`: content-signature guard on the form reset effect
  (`prompt?.id` + `prompt?.updatedAt` + serialized form data); import
  edits survive App re-renders that rebuild `initialData` inline.
- `PromptTableView`: memoized `currentPrompts` + per-mount
  `requestedDetailIdsRef` so uncacheable detail ids cannot produce
  repeating `getPromptDetail` IPC.
- `PromptKanbanView`: same per-mount request dedup.
- `renderer-persistence.ts`: settings diff excludes `settingsUpdatedAt`;
  timestamp-only changes no longer serialize the whole settings state and
  send a full `replaceSettings` IPC.

## Verification

- Test-first confirmed: all 4 new desktop tests failed before the fixes
  (selection reset, form reset, 2× IPC per re-render, `replaceSettings`
  called on timestamp-only change) and pass after.
- Full desktop suite: 639 files / 5740 tests green.
- `apps/desktop`, `packages/core`, `packages/shared` typecheck clean;
  eslint clean on all touched files.

## Notes for follow-ups

- Whole-store settings subscriptions (13 components) still re-render on
  every settings action; bounded waste, tracked in tasks.md.
- `useSmoothStream.ts` remains dead code; candidate for deletion.
