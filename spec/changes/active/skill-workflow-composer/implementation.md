# Implementation

## Status

- Phase: implement
- Status: needs-convergence（功能与测试已落地，等待发布后归档）

## Shipped

- `packages/shared/types/skill.ts`：新增 `SkillWorkflow`、`SkillWorkflowStep`、`CreateWorkflowParams`、`UpdateWorkflowParams`、`WorkflowStepInput`、`SaveWorkflowStepsParams`。
- `packages/db`：`schema.ts` 新增 `skill_workflows` 与 `skill_workflow_steps` 表（FK：workflow CASCADE / skill SET NULL；`UNIQUE(workflow_id, position)`）+ `idx_workflow_steps_workflow` 索引；`init.ts` 幂等建表迁移；新 `skill-workflow.ts`（`SkillWorkflowDB`：CRUD、getAll 聚合、`saveSteps` 全量事务替换、`insertWorkflowDirect` 备份恢复、`MAX_WORKFLOW_STEPS = 200`）；`index.ts` 导出。
- IPC：`workflow:create/update/delete/getAll/saveSteps` 通道；`main/ipc/workflow.ipc.ts`（元数据校验、步骤校验、失效 skillId 置空保快照名）；注册进 `ipc/index.ts`；preload `api/workflow.ts` 挂载 `window.api.workflow`。
- UI：`SkillStoreView` 增 `"workflows"`；侧边栏「技能工作流」导航；`WorkflowManager.tsx`（列表卡片 + 缺失统计、编辑器：名称/描述、步骤增删/上下移、技能搜索选择器、缺失步骤自动开选择器、输入/输出备注）；「复制剧本 / 下载 .md」导出。
- 服务：`services/workflow-export.ts` 纯函数 Markdown 剧本（`buildWorkflowPlaybook` / `summarizeWorkflow`，缺失步骤显式标记）。
- store：`stores/workflow.store.ts`（session-only，DB 为单一数据源，视图打开时加载）。
- i18n：`nav.skillWorkflows` 与 `skill.workflow.*` 全部 7 个 locale。

## Verification

- `TEST-SW-001`（DB 集成，真实 SQLite）：`apps/desktop/tests/unit/main/skill-workflow-db.test.ts`
  - Command: `pnpm vitest run tests/unit/main/skill-workflow-db.test.ts`
  - Result: 16/16 passed；覆盖 CRUD、级联删除、技能删除 SET NULL + 快照保留、保存失败回滚零残留、步骤上限、100 步保存/读取性能（<2s 宽界）。
- `TEST-SW-002`（IPC 校验）：`apps/desktop/tests/unit/main/workflow-ipc.test.ts`
  - Result: 9/9 passed（含失效 skillId 置空、通道前缀错误）。
- `TEST-SW-003`（导出纯函数）：`apps/desktop/tests/unit/services/workflow-export.test.ts`
  - Result: 7/7 passed（空步骤、缺失标记、特殊字符/CJK/emoji、确定性）。
- `TEST-SW-004`（store）：`apps/desktop/tests/unit/stores/workflow-store.test.ts`
  - Result: 6/6 passed。
- 组件：`tests/unit/components/WorkflowManager.test.tsx` 6/6 passed（空态、列表统计、创建进编辑器、保存元数据+步骤、缺失标记、复制剧本）。
- 回归：desktop `pnpm test:run` 654 文件 / 5864 测试全过；desktop/core/db `tsc --noEmit` 干净；`pnpm --filter @agentshub/desktop lint` 零告警。
- Skipped/warnings: 无（SkillManager.tsx 抽取分支后 1480 行，在限额内）。

## Analyze

- Traceability complete: yes（见 design.md Traceability）
- Conflicts/blockers resolved: 无冲突。执行中简化：设计原列有独立 `reorderSteps`，实施确认编辑器走 `saveSteps` 全量事务替换即天然满足 FR-SW-003 的重排原子性，故未单独暴露 reorder IPC（spec 的可观察行为不受影响）。

## Converge

- Stable workflow/knowledge/rules synced: `spec/knowledge/behavior/skills.md` 新增「Skill Workflow Contract」与对应 Stable Scenarios。
- Issues/releases/ADRs/indexes synced: 无关联 issue；发布摘要待随版本发布补充。
- Final change destination: 发布后在 converge 阶段移入 `spec/changes/archive/`。

## Synced Docs

- `spec/knowledge/behavior/skills.md`

## Follow-ups

- 应用内运行工作流（表结构已预留 position/note）。
- 工作流导入/分享、同步到 CLI/Web 端。
