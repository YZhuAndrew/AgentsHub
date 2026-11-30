# Implementation

## Status

Implemented (uncommitted, 2026-09-05).

## Shipped

- New `ScanFilteredEmptyState` component
  (`apps/desktop/src/renderer/components/skill/ScanFilteredEmptyState.tsx`):
  filtered-empty box with title, hint, and a clear button
  (`scan-filtered-empty` / `scan-filtered-empty-clear` test ids).
- `SkillAgentsView`: empty branch now splits on
  `agentSkillRows.length === 0` (existing `skill.noAgentSkills` box) versus
  rows-hidden-by-filters (shared filtered-empty state). Clear resets the
  status filter chips to "all" and the global skill search query to "".
- `SkillProjectsView`: the previous `skill.noResults` box in the filtered
  branch was replaced by the shared filtered-empty state; clear resets
  `projectSkillFilter`, `projectAgentFilter`, and the global search query.
  The truly-empty branch (`skill.projectNoScanResults`) is unchanged.
- `AgentSkillAssetPanel`: when scanned rows exist but the panel's local
  query/filter hides all of them, the shared filtered-empty state renders;
  clear resets the panel query and filter. Otherwise the existing
  `agents.noSkillsDetected` empty state renders.
- `TopBar`: while the module search query is non-empty, the shared search
  box renders an `aria-hidden` primary-tinted overlay
  (`topbar-search-active-indicator` test id). Implemented as a separate
  overlay because `app-wallpaper-search` sets border/background with
  `!important`.
- i18n: added `skill.scanFilteredEmptyTitle`, `skill.scanFilteredEmptyHint`,
  `skill.scanFilteredEmptyClear` to all 7 locales (en, zh, zh-TW, ja, fr,
  de, es), keeping the existing "Skill" terminology per locale.

## Deviations From Design

None material. The badge/stat chips keep unfiltered totals as decided; the
affordance is delivered via the search-box highlight and the filtered-empty
state.

## Verification

- Test-first: the new/updated assertions failed before implementation
  (4 test files, 5 failing tests) and pass after.
- Targeted: `skill-agents-view.test.tsx`,
  `skill-projects-view-overview.test.tsx`,
  `agent-skill-cold-scan.test.tsx`, `top-bar-agent-search.test.tsx` — 33/33
  pass.
- Full desktop suite: 685 files, 6139 tests, 0 failures.
- `eslint` on all touched files: clean (`--max-warnings 0`).
- `pnpm typecheck` (desktop): clean.

## Live Reproduction Reference

Root cause observed on the running desktop app before the fix: stale global
search query `yzhu-` filtered the Agent Skill list to zero while the sidebar
badge showed 14, and the list claimed "这个 Agent 中暂无 Skill". Clearing the
search restored all 14 skills. The filtered-empty state and the search-box
highlight now make this state self-explanatory.
