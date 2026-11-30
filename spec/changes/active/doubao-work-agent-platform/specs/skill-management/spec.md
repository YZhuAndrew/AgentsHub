# Skill Management Delta — Doubao Work Platform

## ADDED Requirements

### Requirement: Built-in Doubao Work platform identity

AgentsHub SHALL expose 豆包工作 (Doubao Work) as a built-in skill platform with id `doubao`, display name `豆包工作`, and default roots `~/Doubao` (darwin/linux) and `%USERPROFILE%\Doubao` (win32).

#### Scenario: Platform registration is discoverable

- **WHEN** the renderer or CLI resolves the built-in platform registry
- **THEN** `getPlatformById("doubao")` returns the platform with `skillsRelativePath: "skills"`
- **AND** `DEFAULT_SKILL_PLATFORM_ORDER` contains `doubao` exactly once.

#### Scenario: Skill distribution targets the Doubao skills directory

- **WHEN** a user installs a Skill to the Doubao Work platform from the Agent workspace
- **THEN** the Skill package is published under `~/Doubao/skills/<skill-name>/` on macOS
- **AND** no MCP, rules, plugin, or config-file paths are advertised for this platform.

### Requirement: Capability declarations stay exhaustive

The depth-capability inventory SHALL declare entries for every built-in platform, including `doubao`, so the inventory and registry id sets remain equal.

#### Scenario: Doubao depth adapters remain planned

- **WHEN** the capability inventory for `doubao` is computed
- **THEN** providerModel, sessions, and usage are `planned` with non-empty evidence strings
- **AND** appearance is `unsupported`.
