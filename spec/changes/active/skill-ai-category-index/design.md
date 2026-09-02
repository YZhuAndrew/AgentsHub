# Design

<!-- traceability: enforced -->

## `DES-SA-001`: Overview

复用两条已验证的既有模式拼装本功能：数据层仿 `tags` JSON 列惯例（自由类别字符串数组，不建类别注册表，索引页 distinct 聚合）；分析任务仿 `skill-safety-scan.ts` 主进程批量模式（`packages/core/src/ai-client.ts` 的 `chatCompletion` + `responseFormat: json_object`，requestId 进度事件）。UI 以 Skills 模块既有子视图机制接入（`SkillStoreView` 增 `"index"`）。

## Affected Areas

- Data model:
  - `packages/db/src/schema.ts`：`skills` 表追加 `ai_categories TEXT`、`ai_analysis_summary TEXT`、`ai_analyzed_at INTEGER`、`ai_analysis_content_hash TEXT`。
  - `packages/db/src/init.ts`：`skillNewColumns` 数据驱动迁移列表追加同 4 列（幂等 ALTER TABLE）。
  - `packages/db/src/skill.ts`：`rowToSkill` 映射、`create`/`update` 序列化白名单、`renameAnalysisCategory`（事务内批量读-改-写，from→to 同名去重）。
  - `packages/shared/types/skill.ts`：`Skill` 增 `ai_categories?: string[]`、`ai_analysis_summary?: string | null`、`ai_analyzed_at?: number | null`、`ai_analysis_content_hash?: string | null`；新增 `SkillAnalysisProgressDetail`、`UpdateSkillAnalysisParams`、`SkillAnalysisRunResult`。
  - `ai_*` 定位为 DB-only 派生元数据：不进 SKILL.md frontmatter（`METADATA_KEYS` 不含），不影响 canonical 文件同步。
- IPC / API:
  - `packages/shared/constants/ipc-channels.ts`：`SKILL_ANALYZE_CATEGORIES`（`skill:analyzeCategories`）、`SKILL_ANALYZE_CATEGORIES_PROGRESS`（`skill:analyzeCategories:progress`）、`SKILL_ANALYZE_CATEGORIES_CANCEL`（`skill:analyzeCategories:cancel`）、`SKILL_SET_SKILL_ANALYSIS`（`skill:setSkillAnalysis`）、`SKILL_RENAME_ANALYSIS_CATEGORY`（`skill:renameAnalysisCategory`）。
  - `apps/desktop/src/main/ipc/skill/analysis-handlers.ts`：新 handler 模块，注册进 `skill.ipc.ts` 聚合器；校验风格与 `crud-handlers.ts` 一致（通道前缀错误、剥离越权字段）。
  - `apps/desktop/src/preload/api/skill.ts`：`analyzeCategories`、`cancelAnalysisCategories`、`setSkillAnalysis`、`renameAnalysisCategory`、`onAnalysisCategoriesProgress`。
- Filesystem / sync: 无文件系统写入；不触碰 canonical 库与本地 repo。
- UI / UX:
  - `skill-store-types.ts`：`SkillStoreView` 增 `"index"`。
  - `SidebarSkillPanel.tsx`：新增"技能索引"导航项（lucide 图标）。
  - `SkillManager.tsx`：`"index"` lazy 渲染分支（复用 `SkillViewTransition`）。
  - 新组件 `SkillIndexView.tsx` + 单技能类别编辑 chips + 类别重命名/合并 dialog。
  - 新纯服务 `renderer/services/skill-category-index.ts`（聚合/计数/未分析分组）与 `renderer/services/skill-analysis-runner.ts`（进度订阅 + 单飞行）。
  - i18n：`skill.analysis.*` 命名空间 × 7 locales。

## Tradeoffs

- 自由字符串类别 vs 类别注册表：选字符串数组（与 tags 惯例一致、少一张表）；代价是重命名需全表批量更新，200 行量级可接受，事务保证原子。
- 串行批次 vs 并发池：选串行 + 批间延迟（简单、对 API 限速友好）；200 技能约 20 批 × 5–10s，进度可见即可接受。
- v1 不新增 AI 设置场景路由，复用默认文本模型选择；后续可加 `skillClassification` 路由到 fastText。
- 增量判据用内容哈希而非 `ai_analyzed_at < updated_at`（`updated_at` 存在被无条件刷新导致守卫失效的已知坑）。

## Failure And Rollback

- External boundary: AI API（网络失败、超时、非法 JSON、限速）。
- Partial failure behavior: 单批失败记录失败清单并继续后续批次；已成功批次结果已逐批持久化，不回滚。
- Recovery/rollback: 任务可重跑（增量自动补齐失败/未析技能）；代码回滚后新增列被旧代码忽略，无数据损坏路径。

## Analyze Result

- Requirement links: FR-SA-001..006 ↔ DES-SA-001（单一设计覆盖，模块边界见 Affected Areas）。
- Verification links: TEST-SA-001..004 ↔ T（见 tasks.md）。
- Blocking conflicts: 无。与 active 变更 `skill-source-identity-contract`（身份字段）、`skill-batch-import-zip-and-multi-url`（批量导入）无表列/通道冲突；本次新增列与通道均为独立命名。
- Unresolved `[待确认]`: 无（分类体系、触发方式已按推荐项记录于 proposal.md，可后续调整）。

## Traceability

| Requirement  | Design      | Verification  | Task          |
| ------------ | ----------- | ------------- | ------------- |
| `FR-SA-001`  | `DES-SA-001` | `TEST-SA-001/002` | `T-SA-002/003` |
| `FR-SA-002`  | `DES-SA-001` | `TEST-SA-002` | `T-SA-003`    |
| `FR-SA-003`  | `DES-SA-001` | `TEST-SA-004` | `T-SA-004`    |
| `FR-SA-004`  | `DES-SA-001` | `TEST-SA-001` | `T-SA-002`    |
| `FR-SA-005`  | `DES-SA-001` | `TEST-SA-002` | `T-SA-003`    |
| `FR-SA-006`  | `DES-SA-001` | `TEST-SA-004` | `T-SA-003`    |
