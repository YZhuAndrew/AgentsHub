# Proposal — Skill list metadata projection (skill:getAllMeta)

## Phase And Status

- Phase: specified (not implemented — deliberately deferred)
- Status: awaiting an implementation window isolated from the in-flight
  skill-domain work
- Primary requirement: `FR-SKILLMETA-001` (see `specs/ipc/spec.md`)

## Why

`skill:getAll` runs `SELECT * FROM skills`, shipping `content`,
`instructions`, `mcp_config`, `safety_report`, and `ai_analysis_summary`
for every skill over IPC on every library refresh (startup, after each
import/scan). Cost is tripled: main-process serialization + structured
clone + renderer deserialization. Prompts already have the correct
pattern (`prompt:getAllMeta`, `packages/db/src/prompt.ts`).

## Why deferred now

The consumer audit found `content`/`instructions` read from store skill
objects in 10+ renderer files (detail page ×17, registry actions ×10,
manual create form ×8, source-update workflows ×14, safety scan, export).
A correct projection requires a detail-lazy loading contract (fetch full
skill on selection) and touching every non-detail consumer — while the
working tree already carries substantial uncommitted skill-domain
changes. Layering an IPC contract change on top of that would entangle
rollback boundaries. This change is scoped and ready to implement once
the current skill work is committed.

## Scope (design for the future implementation)

- `packages/db/src/skill.ts`: `getAllMeta()` projection — all columns
  except `content`, `instructions` (duplicated content), `mcp_config`,
  and `safety_report`; `ai_analysis_summary` stays (index cards render
  it).
- `packages/shared/constants/ipc-channels.ts` + handler + preload:
  `skill:getAllMeta`.
- Renderer `loadSkills` switches to the projection; selecting a skill
  fetches the full body via the existing `skill:get` and caches it;
  detail-page consumers read the hydrated selection.
- Non-detail consumers (safety batch scan, export, source update) fetch
  bodies by id at action time.

## Rollback Thinking

Revert to `skill:getAll` for `loadSkills`; projection adds no schema or
persisted-format change.
