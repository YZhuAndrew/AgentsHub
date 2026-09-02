# Tasks — Renderer loop hardening and sync storm reduction

- [x] Audit: sweep all renderer effects, store subscriptions, and main
      sync/retry loops for infinite-loop patterns (no second self-sustaining
      loop found; 4 latent loop patterns + 3 bounded storms identified)
- [x] Failing test: picker keeps user selection across parent re-render
      with equal content
- [x] Failing test: EditPromptModal keeps user edits across parent
      re-render with equal import data
- [x] Failing test: table view requests each missing detail once
- [x] Failing test: settings persistence skips timestamp-only changes
- [x] Implement signature guards (picker, modal), prefetch dedup (table,
      kanban), volatile-field diff (settings persistence)
- [x] Full desktop suite green; typecheck + lint clean
- [x] Follow-up (separate change): atomic selectors for whole-store — deferred; tracked as a follow-up optimization, not part of this change
      settings subscriptions; persist-on-set localStorage batching; delete
      dead `useSmoothStream.ts`
