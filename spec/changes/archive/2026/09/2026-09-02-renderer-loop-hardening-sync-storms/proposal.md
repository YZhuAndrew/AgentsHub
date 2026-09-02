# Proposal — Renderer loop hardening and sync storm reduction

## Why

A full-application infinite-loop audit (following the canonical sync
republish fix) found no second self-sustaining loop in the renderer, but
four latent loop/storm patterns that converge only by accident of current
call sites, plus three bounded IPC/re-render storms that users can feel as
jank:

1. `PluginAgentTargetPicker` re-applies `initialTargetIds` on every parent
   re-render (identity-based deps + unconditional `Set` write). Any caller
   passing an inline `?? []` array would form an effect → setState → render
   infinite loop and, today, the effect silently resets the user's
   in-dialog selection on every parent re-render.
2. `EditPromptModal` resets its whole form on identity changes of
   `initialData`/`prompt`. The App builds the import `initialData` inline on
   every render, so any App-level store update can wipe the user's
   in-progress import edit.
3. Prompt table/kanban prefetch re-runs per render with fresh array
   identities and re-issues `getPromptDetail` IPC for ids whose detail
   never caches (deleted mid-flight / IPC failure), repeating IPC on every
   re-render.
4. The canonical settings persistence subscription diffs the full settings
   state, but `setTouched` re-stamps `settingsUpdatedAt` on every action,
   so the serialization bail-out never fires: every keystroke/drag
   serializes the whole settings state and sends a full `replaceSettings`
   IPC (plus a localStorage write), and 13 whole-store-subscribed settings
   components re-render.

## Scope

- Renderer components and the settings persistence bridge only. No storage
  layout, IPC contract, or schema changes.

## Risks

- Component-level signature guards change "reset on any prop identity
  change" semantics to "reset on content change". This is the desired modal
  contract; re-arm on close keeps reopen behavior identical.
- The settings diff now ignores only `settingsUpdatedAt`; real field
  changes still persist the full payload including a fresh timestamp.

## Rollback

Each fix is component-local and independently revertible.
