# Spec Delta — Skills / Shared Distribution Target Consumers

## Added Requirements

### FR-SHR-001: Known consumers of the shared skill directory

- `SharedSkillDistributionTarget` MUST record `knownConsumers`: agents that
  natively read `~/.agents/skills` as their skill home.
- Consumers MUST NOT be added to `SKILL_PLATFORMS`; the shared target is
  their only distribution path (stable spec §3.3).
- The renderer shared-target label MUST surface the consumer list via
  `skill.sharedTargetLabelWithConsumers` in all 7 locales.

#### Scenarios

- Given the batch deploy dialog or platform target rows, when the shared
  target renders, then its label shows "Shared Agent Skills (Warp)"-style
  interpolation in the active locale.
- Given a consumer agent, when the platform matrix evolves, then the
  contract test enforces that no SKILL_PLATFORMS entry duplicates a recorded
  shared-directory consumer.
