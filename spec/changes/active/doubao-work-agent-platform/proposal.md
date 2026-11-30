# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-DOUBAO-001`
- Exit condition: 豆包工作 (Doubao Work) is available as a built-in AgentsHub Agent and Skill target with a verified local skills root; MCP, rules, plugin, and session adapters stay unavailable until their local contracts are confirmed.

## Why

豆包工作 (Doubao Work) 是字节跳动在豆包客户端内提供的 AI 办公 Agent（工作任务模式），增长迅速。它把用户自定义技能存放在多 profile 数据目录的活跃 profile workspace 下（本机实测：`~/Library/Application Support/Doubao/Profile 2/.doubao/agent_mode/workspace/.user_skills/`，标准 SKILL.md 包结构），社区报道也确认它会读写本机 Agent Skill 目录。AgentsHub 应当把它作为内置平台目标，而不是要求用户手工创建 custom agent。

## Scope

- In scope: built-in platform identity (`doubao`), default roots, Skill distribution (`~/Doubao/skills/`), platform icon, capability inventory declarations, tests, and stable reference documentation.
- Out of scope: installing the Doubao desktop app, managing Doubao accounts, MCP config writing (no confirmed local MCP contract), rules files, plugin bundles, session/transcript adapters, and Doubao cloud-side skill marketplace integration.

## Risks

- 官方尚未公开文档化本地 skills 目录；当前依据是本机实测 `~/Doubao/skills` 与社区报道，字节后续版本可能改变路径。
- Windows/Linux 根目录为 AgentsHub 推断（跟随 macOS 的家目录相对布局），未在本轮验证。
- 豆包工作会扫描并复制其他 Agent 的技能目录（社区报道）；AgentsHub 分发到 `~/Doubao/skills/` 的内容可能被豆包客户端二次复制，属于单向分发假设，卸载 AgentsHub 分发不影响豆包自己的副本。

## Rollback Thinking

- 平台条目为纯增量。移除内置平台条目不会改动任何豆包自有文件；已分发的技能目录可由用户手工删除。

## Related Records

- Stable workflow/knowledge docs: `spec/knowledge/reference/agent-platforms.md`
- Evidence: local machine inspection on 2026-09-04 found `~/Doubao/skills/` alongside `~/Doubao/chats/`; huxiu.com coverage confirms Doubao Work reads local Agent Skill directories.
