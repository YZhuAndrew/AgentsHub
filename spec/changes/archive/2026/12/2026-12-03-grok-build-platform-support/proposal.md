# Proposal

## Phase And Status

- Phase: implement
- Status: archived — 上游变更副本（2026-12-03 归档）。本文件夹由上游（lingxiaotian，2026-08-03）编写、经 c408bd35（2026-08-28 upstream merge）带入，内容反映合并时点的上游状态，此后本地从未维护。Grok Build 平台本地已由 platforms.ts `grok` 条目独立落地（含 provider 适配器与会话解析器），本副本的剩余上游工作（MCP/Plugin 专用适配）需要时从上游重新拉取。
- Primary requirement: `FR-GROK-001`
- Exit condition: Grok Build is available as a built-in AgentsHub Agent and Skill target with verified rules, configuration, Agent, command, and Plugin discovery paths; MCP and Plugin bundle distribution remain unavailable until they have Grok-specific adapters.

## Why

Grok Build is an extensible coding agent with documented user and project Skill,
Plugin, MCP, and configuration surfaces. AgentsHub should expose it as a native
platform target instead of requiring users to create a generic custom agent.

## Scope

- In scope: built-in platform identity, documented default paths, Skill distribution, global rules, Agent/command/Plugin discovery metadata, configuration visibility, safe asset classification, platform visibility, tests, and stable reference documentation.
- Out of scope: installing the Grok CLI, managing xAI authentication or API keys, starting ACP sessions, or writing Grok Build project configuration automatically.

## Risks

- Grok Build is beta and its local contracts may change quickly.
- User and project configuration have different ownership; AgentsHub must not write project configuration without an explicit project workflow.
- Grok's TOML MCP schema uses `headers`, while AgentsHub's existing Codex TOML adapter writes `http_headers`; treating them as the same target would produce invalid Grok remote MCP configuration.

## Rollback Thinking

- The platform entry is additive. Disabling the built-in platform leaves all Grok-owned files unchanged.

## Related Records

- Stable workflow/knowledge docs: `spec/knowledge/reference/agent-platforms.md`, `spec/knowledge/behavior/skills.md`
