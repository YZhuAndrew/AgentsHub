# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-SKILL-SCAN-AFFORDANCE-001`
- Exit condition: filtered-empty states are distinguishable from truly-empty states on all skill scan surfaces, and the top search box visibly indicates an active query.

## Why

The Agent Skill view filters its skill list by the global skill search query
and by status filter chips, while sidebar badges and stat chips keep showing
unfiltered totals. When a stale search keyword (observed live: `yzhu-`) hides
every row, the list shows "这个 Agent 中暂无 Skill" even though the agent has
14 skills, and the badge count appears inconsistent with the list. Users
cannot tell "this agent has no skills" from "a search keyword is hiding the
skills", and forget that a keyword filter is active.

## Scope

- In scope:
  - A shared "filtered empty" state (title + hint + one-click clear of the
    active search keyword and status filters) used by the Agent Skill view,
    the Project Skill view, and the agent workbench Skill asset panel.
  - A visible highlight on the top search box while it holds a non-empty
    query.
  - i18n copy for the new state in all 7 locales.
- Out of scope:
  - Changing badge/stat chip counts (they intentionally show unfiltered
    totals; user decision 2026-09-05).
  - Scoping or resetting the global search query automatically on view
    switches.
  - `isAgentsHubManagedLink` detection for links pointing into skill
    workspace caches (recorded as a separate observation).

## Risks

- Existing tests pin the old copy for the filtered-empty case in the Agent
  Skill view; they must be updated together with the behavior change.
- The top search box is shared across prompt/skill/MCP/plugins modules; the
  highlight must be purely additive styling so other modules only gain the
  same affordance.

## Rollback Thinking

Single shared component plus small call-site edits; reverting the component
file and the call-site diffs restores the previous empty states. The TopBar
highlight is an isolated conditional overlay.

## Related Records

- Issue: none (user-reported UI confusion, 2026-09-05).
- ADR: none.
- Stable workflow/knowledge docs: `spec/knowledge/behavior/` skill scan
  behavior (no change to scan semantics).
