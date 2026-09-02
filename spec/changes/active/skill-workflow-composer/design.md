# Design

<!-- traceability: enforced -->

## `DES-SW-001`: Overview

工作流作为独立实体端到端成域（仿技能既有分层）：`packages/db` 新表 + `SkillWorkflowDB` → `packages/shared` 类型与通道常量 → desktop main `workflow.ipc.ts` → preload `api/workflow.ts` → renderer `workflow.store.ts` → `WorkflowManager` UI（列表 + 编辑器 + 导出）。导出为 renderer 纯函数拼 Markdown，无运行时依赖。

## Affected Areas

- Data model:
  - `packages/db/src/schema.ts` 新增两表：
    - `skill_workflows`：`id TEXT PK, name TEXT NOT NULL, description TEXT, icon_emoji TEXT, sort_order INTEGER DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER`
    - `skill_workflow_steps`：`id TEXT PK, workflow_id TEXT NOT NULL REFERENCES skill_workflows(id) ON DELETE CASCADE, skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL, skill_name TEXT NOT NULL, position INTEGER NOT NULL, note TEXT, created_at INTEGER NOT NULL, UNIQUE(workflow_id, position)` + `idx_workflow_steps_workflow(workflow_id, position)`
  - `packages/db/src/init.ts`：`CREATE TABLE IF NOT EXISTS` 幂等迁移（与 schema.ts 同 DDL）。
  - `packages/db/src/skill-workflow.ts`：`SkillWorkflowDB` — `create/getById/getAll(含 steps 聚合)/update/delete`、`saveSteps`（事务全量替换）、`reorderSteps`（事务内先置负位规避 UNIQUE 冲突）、`insertWorkflowDirect/insertStepDirect`（备份恢复）。
  - `packages/shared/types/skill.ts`：`SkillWorkflow`、`SkillWorkflowStep`、`CreateWorkflowParams`、`UpdateWorkflowParams`、`SaveWorkflowStepsParams`。
- IPC / API:
  - `packages/shared/constants/ipc-channels.ts`：`WORKFLOW_CREATE`（`workflow:create`）、`WORKFLOW_UPDATE`（`workflow:update`）、`WORKFLOW_DELETE`（`workflow:delete`）、`WORKFLOW_GET_ALL`（`workflow:getAll`）、`WORKFLOW_SAVE_STEPS`（`workflow:saveSteps`）。
  - `apps/desktop/src/main/ipc/workflow.ipc.ts`：handler 模块（校验风格同 `skill/crud-handlers.ts`：通道前缀错误、剥离越权字段如 `id`/`created_at`），注册进 `ipc/index.ts`。
  - `apps/desktop/src/preload/api/workflow.ts`：5 个方法，挂载进 `preload/index.ts`。
- Filesystem / sync: 无文件系统写入；删除技能经既有 `SkillDB.delete` 触发 FK SET NULL，无需钩子。
- UI / UX:
  - `skill-store-types.ts`：`SkillStoreView` 增 `"workflows"`。
  - `SidebarSkillPanel.tsx`：新增"技能工作流"导航项（lucide `WorkflowIcon`）。
  - `SkillManager.tsx`：`"workflows"` lazy 渲染分支（复用 `SkillViewTransition`）。
  - 新组件：`WorkflowManager.tsx`（列表/编辑器切换）、`WorkflowEditor.tsx`（步骤列表：技能搜索下拉、note 输入、上移/下移/删除、缺失标记与替换）、`WorkflowExportMenu`（复制/保存）。
  - `renderer/stores/workflow.store.ts`：独立 persist store（`"workflow-store"`），不并入 skill store（实体独立、避免 skill-library-actions 继续膨胀）。
  - `renderer/services/workflow-export.ts`：Markdown 剧本纯函数。
  - i18n：`skill.workflow.*` 命名空间 × 7 locales。

## Tradeoffs

- 全量保存 steps vs 逐步增量 IPC：选全量事务替换（编辑器模型简单、原子性好、天然处理重排）；代价是大工作流重复写，200 步上限内可接受。
- 独立 workflow store vs 并入 skill store：选独立（skill-library-actions.ts 已 762 行，避免继续膨胀；工作流生命周期独立）。
- 上下移按钮 vs 拖拽：v1 上下移按钮（无既有拖拽库依赖）。
- `skill_name` 快照冗余：接受冗余换取技能删除后链条可读、剧本可导出。

## Failure And Rollback

- External boundary: SQLite（约束冲突、事务失败）。
- Partial failure behavior: `saveSteps`/`reorderSteps` 单事务，失败整体回滚，UI 保留编辑态并提示错误。
- Recovery/rollback: 回滚代码后新表残留无害；导出/编辑均为无破坏性操作。

## Analyze Result

- Requirement links: FR-SW-001..004 ↔ DES-SW-001。
- Verification links: TEST-SW-001..004 ↔ T（见 tasks.md）。
- Blocking conflicts: 无。新表/新通道命名独立，不与 `skill-source-identity-contract`、`skill-batch-import-zip-and-multi-url` 等 active 变更冲突。
- Unresolved `[待确认]`: 无（v1 范围按推荐项记录于 proposal.md）。

## Traceability

| Requirement  | Design      | Verification  | Task          |
| ------------ | ----------- | ------------- | ------------- |
| `FR-SW-001`  | `DES-SW-001` | `TEST-SW-001/002` | `T-SW-002/003/004` |
| `FR-SW-002`  | `DES-SW-001` | `TEST-SW-001` | `T-SW-002`    |
| `FR-SW-003`  | `DES-SW-001` | `TEST-SW-001` | `T-SW-002`    |
| `FR-SW-004`  | `DES-SW-001` | `TEST-SW-003` | `T-SW-005`    |
