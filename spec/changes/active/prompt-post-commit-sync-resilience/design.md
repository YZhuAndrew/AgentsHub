# Design — Prompt post-commit sync resilience

## Approach

Mirror the `PROMPT_CREATE` handler's post-commit protection:

- `PROMPT_UPDATE`: capture `db.update(...)` result; if truthy, call
  `syncPrompts([id])` inside `try/catch`; on catch log
  `[prompt:update] committed but workspace sync failed for <id>` and still
  return the updated row.
- `PROMPT_RENAME_TAG`: capture `db.renameTag(...)` affected ids; call
  `syncPrompts(affectedIds)` inside `try/catch`; on catch log
  `[prompt:renameTag] ...` and return `true`.

## Affected modules

- `apps/desktop/src/main/ipc/prompt.ipc.ts` (handlers only; DB classes and
  workspace services unchanged)
- `apps/desktop/tests/unit/main/prompt-ipc-create-resilience.test.ts`
  (added scenarios; file name kept to preserve history)

## Tradeoffs

- A failing workspace sync now leaves a stale `.md` on disk until the next
  full sync. This matches the create handler's shipped behavior; drift
  detection makes the next targeted/full sync rewrite the file.

## Verification

- `pnpm test -- tests/unit/main/prompt-ipc-create-resilience.test.ts --run`
- `pnpm test -- tests/unit/main/prompt-ipc-sync-wiring.test.ts --run`
