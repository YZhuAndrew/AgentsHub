# Proposal — Prompt post-commit sync resilience (update / tag rename)

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-CAN-001` (prompt mutations must not be reported as failed after the row is committed)
- Exit condition: `PROMPT_UPDATE` and `PROMPT_RENAME_TAG` return success when the post-commit workspace sync fails; regression tests prove it.

## Why

The `2026-08-24-canonical-inventory-trash-tolerance` change (shipped v0.8.4) fixed this
failure class for `PROMPT_CREATE` only and explicitly deferred "other mutation
entry points" as follow-up work. During post-merge verification the same defect
remains in two handlers:

- `PROMPT_UPDATE`: `db.update(id, data)` commits, then `syncPrompts([id])`
  (canonical graph publication + workspace file rewrite) can throw. The IPC
  call rejects, the edit dialog reports a save error, but the data is already
  persisted — the user sees "保存出错" for a save that succeeded.
- `PROMPT_RENAME_TAG`: `db.renameTag(...)` commits, then `syncPrompts(affectedIds)`
  can throw; the renderer reports failure although rows are updated.

## Scope

- In scope:
  - `apps/desktop/src/main/ipc/prompt.ipc.ts`: wrap post-commit
    `syncPrompts` for update and tag rename in the same catch-and-log
    treatment as create.
  - Regression tests in `prompt-ipc-create-resilience.test.ts` (renamed
    scope covers all prompt mutations).
- Out of scope:
  - Changing the canonical publication transaction boundary.
  - Retrying failed syncs (drift detection on next full sync already repairs).

## Risks

- Silently acknowledging a mutation whose workspace file is stale. Accepted:
  the targeted sync has drift detection and the next full sync rewrites the
  file; canonical graph remains DB-authoritative.

## Rollback Thinking

Revert the handler wrappers and the added tests; no data or schema impact.
