# Skill Scan Filter Affordance Delta

## ADDED Requirements

### Requirement: Filtered-empty states must be distinguishable from truly-empty states

Skill scan surfaces SHALL distinguish "no skills exist" from "search keyword
or status filters are hiding skills" whenever a list renders zero visible
rows while scanned rows exist.

#### Scenario: Agent Skill view with a hiding search keyword

- GIVEN an agent scan result with at least one skill
- AND the global skill search query matches none of them
- WHEN the skill list renders
- THEN the list shows a filtered-empty state with a clear action
- AND the list does NOT show the "no skills in this agent" empty state

#### Scenario: Agent Skill view with a truly empty agent

- GIVEN an agent scan result with zero skills
- WHEN the skill list renders
- THEN the list shows the existing "no skills in this agent" empty state
- AND no filtered-empty state or clear action is rendered

#### Scenario: Clearing from the filtered-empty state

- GIVEN the filtered-empty state is visible in the Agent Skill view
- WHEN the user activates the clear action
- THEN the global skill search query is cleared
- AND the status filter chips reset to "all"
- AND previously hidden skills become visible

#### Scenario: Project Skill view filtered to zero rows

- GIVEN a project scan result with at least one skill
- AND the search query or status/agent filters hide every row
- THEN the list shows the filtered-empty state with the clear action
- AND activating the clear action resets the search query and both filter
  chips

#### Scenario: Agent workbench Skill asset panel filtered to zero rows

- GIVEN a scan result with at least one skill in the agent workbench
- AND the panel's local search query or filter hides every row
- THEN the panel shows the filtered-empty state with the clear action
- AND activating the clear action resets the panel query and filter

### Requirement: Active search query must be visually indicated

The top search box SHALL render a distinct highlight while its bound query is
non-empty, in every module that shows the box.

#### Scenario: Highlight follows the query

- GIVEN the top search box is visible
- WHEN the bound query is empty
- THEN the search box renders without the active highlight
- WHEN the bound query becomes non-empty
- THEN the search box renders the active highlight
- AND the highlight disappears again after the query is cleared
