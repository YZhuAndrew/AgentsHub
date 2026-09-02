# Implementation — Prompt post-commit sync resilience

## Shipped (working tree, pending commit approval)

- `PROMPT_UPDATE` and `PROMPT_RENAME_TAG` now wrap the post-commit
  `syncPrompts` call in create-style catch-and-log; a workspace sync failure
  after the DB commit no longer rejects the IPC call.
- New regression scenarios in
  `apps/desktop/tests/unit/main/prompt-ipc-create-resilience.test.ts`.

## Verification

- `pnpm test -- tests/unit/main/prompt-ipc-create-resilience.test.ts --run`: 4 passed
- `pnpm test -- tests/unit/main/prompt-ipc-sync-wiring.test.ts --run`: 5 passed
- `pnpm typecheck`: passed
- `pnpm lint`: 0 warnings
- Full desktop suite: 636 files / 5728 tests passed

## Notes

- Follow-up of `spec/changes/archive/2026/08/2026-08-24-canonical-inventory-trash-tolerance/`
  (its out-of-scope item "编辑弹窗等其他入口的静默吞错排查").
