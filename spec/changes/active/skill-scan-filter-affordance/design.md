# Design

## Approach

One small shared component renders the filtered-empty state; call sites keep
their existing truly-empty markup and decide between the two by comparing
scanned row totals against visible row counts. The TopBar highlight is a
conditional overlay element so it does not fight the `!important` CSS
variables on `app-wallpaper-search`.

## Affected Modules

- `apps/desktop/src/renderer/components/skill/ScanFilteredEmptyState.tsx`
  (new): dashed-border box, title/hint, one clear button.
  - i18n keys: `skill.scanFilteredEmptyTitle`, `skill.scanFilteredEmptyHint`,
    `skill.scanFilteredEmptyClear` (all 7 locales).
  - Test ids: `scan-filtered-empty`, `scan-filtered-empty-clear`.
- `SkillAgentsView.tsx`: split the empty branch into
  `agentSkillRows.length === 0` (existing `skill.noAgentSkills` box) versus
  filtered (`ScanFilteredEmptyState`). Clear action resets `agentSkillFilter`
  to `"all"` and the global `searchQuery` to `""`.
- `SkillProjectsView.tsx`: replace the `skill.noResults` box in the filtered
  branch with `ScanFilteredEmptyState`. Clear action resets
  `projectSkillFilter`, `projectAgentFilter`, and the global `searchQuery`.
  The truly-empty branch (`skill.projectNoScanResults`) stays unchanged.
- `agent/AgentSkillAssetPanel.tsx`: when `rows.length > 0` and
  `visibleRows.length === 0`, render `ScanFilteredEmptyState` (clearing the
  panel's local `query` and `filter`); otherwise keep
  `agents.noSkillsDetected`.
- `layout/TopBar.tsx`: while the merged `searchQuery` is non-empty, render an
  `aria-hidden` overlay (`data-testid="topbar-search-active-indicator"`)
  with a primary-tinted border/background inside the shared search box.

## Data / Contract Impact

None. No IPC, persistence, schema, or shared-type changes. Pure renderer
presentation state.

## Tradeoffs

- Badges and stat chips intentionally keep unfiltered totals (user decision
  2026-09-05); the affordance compensates by making the active filter
  visible in two places (search box highlight, filtered-empty state) instead
  of changing counts.
- The clear action resets filters as well as the search keyword so one click
  always reveals the hidden rows regardless of which condition hid them.

## Verification

- Component tests: `skill-agents-view.test.tsx` (both empty variants + clear
  action), `skill-projects-view-overview.test.tsx` (filtered variant +
  clear), `agent-skill-cold-scan.test.tsx` (panel filtered variant + clear),
  `top-bar-agent-search.test.tsx` (highlight follows query).
- Full desktop Vitest suite, lint, and typecheck must pass.
