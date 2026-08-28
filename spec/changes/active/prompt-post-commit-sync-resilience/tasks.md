# Tasks — Prompt post-commit sync resilience

- [x] Reproduce in tests: `PROMPT_UPDATE` rejects after a committed update
- [x] Reproduce in tests: `PROMPT_RENAME_TAG` rejects after a committed rename
- [x] Wrap post-commit `syncPrompts` in create-style catch-and-log for both handlers
- [x] `prompt-ipc-create-resilience.test.ts` green (4 tests)
- [x] `prompt-ipc-sync-wiring.test.ts` green (5 tests)
- [x] desktop typecheck + lint clean
