# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-SW-001`
- Exit condition: 工作流 CRUD、步骤编排、缺失技能容错、Markdown 剧本导出全部可用并验证通过。

## Why

用户希望把技能库里的多个技能按业务场景串成自己的工作流（例如：写作 → 排版 → 生图配图）。技能库没有任何分组/编排概念，技能彼此孤立。本次变更新增"技能工作流"实体：有序技能链，每步记录引用技能与输入/输出约定，支持导出为一份完整的 Markdown 工作流剧本，供用户在 Claude Code 等智能体中按剧本使用。

决策记录（用户未及时应答澄清问题，按推荐项执行，后续可调整）：

- v1 范围：可视化编排 + 导出剧本；不做应用内运行（表结构已预留 position/note，运行能力留待后续迭代）。
- 入口：Skills 模块新增"技能工作流"子视图；CLI/Web 端后续再说。

## Scope

- In scope:
  - 新表 `skill_workflows` + `skill_workflow_steps`（schema + 幂等迁移）
  - `packages/db/src/skill-workflow.ts`（SkillWorkflowDB：CRUD、steps 事务保存/重排、备份恢复直插）
  - `workflow:*` IPC 通道 + handler + preload API + shared 类型
  - 独立 `workflow.store.ts` + 工作流列表/编辑器 UI + Markdown 剧本导出（复制/保存）
  - 技能删除时步骤容错（FK SET NULL + 技能名快照 + 缺失标记 + 一键替换）
- Out of scope:
  - 应用内运行工作流、跨工作流依赖/条件分支/循环
  - 把 Prompt/Rules/MCP 串入工作流
  - 工作流的导入/分享格式、同步到远端
  - CLI / Web / Worker 端

## Risks

- 技能被删除后步骤悬空：以 FK ON DELETE SET NULL + `skill_name` 快照兜底，UI 明确标记"技能已缺失"并可替换，链条不断。
- steps 位置唯一约束与重排冲突：事务内先置负位再更新。
- 编辑器丢失未保存修改：采用显式保存模型（保存按钮全量提交 steps），不做自动保存。

## Rollback Thinking

- 两张新表独立于既有表（仅引用 `skills(id)`），回滚代码后表残留无害；无既有数据被改写。
- 导出为纯 renderer 逻辑（纯函数拼 Markdown），无持久化副作用。

## Related Records

- Issue: N/A（用户直接需求）
- ADR: 无需（表结构仿 `skill_versions`/`folders` 既有惯例）
- Stable workflow/knowledge docs: `spec/knowledge/behavior/`（converge 时增补工作流行为）
