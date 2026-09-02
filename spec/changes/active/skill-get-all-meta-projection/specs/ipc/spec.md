# Spec Delta — IPC (skill list projection)

## ADDED Requirements

### FR-SKILLMETA-001: Metadata-only skill list loading

**Requirement:** Renderer library refreshes must load skill metadata
through a projection that excludes body payloads (`content`,
`instructions`, `mcp_config`, `safety_report`) while keeping fields the
list/index UI renders (including `ai_analysis_summary`). Full bodies are
fetched on selection or at action time by id.

**Scenario: library refresh**

- **WHEN** the renderer loads the skill library
- **THEN** the IPC payload per skill contains no body columns; list,
  gallery, and index views render unchanged

**Scenario: opening a skill**

- **WHEN** a skill is selected in the detail view
- **THEN** the full skill (body included) is fetched once by id and the
  detail page renders from the hydrated object
