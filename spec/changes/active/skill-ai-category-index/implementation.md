# Implementation

## Status

- Phase: implement
- Status: needs-convergence（功能与测试已落地，等待发布后归档）

## Shipped

- `packages/shared/types/skill.ts`：`Skill` 增 `ai_categories` / `ai_analysis_summary` / `ai_analyzed_at` / `ai_analysis_content_hash`；新增 `SkillAnalysisRunOptions`、`SkillAnalysisProgressDetail`、`SkillAnalysisRunResult`、`UpdateSkillAnalysisParams`。
- `packages/db`：`schema.ts` 新装 schema 加 4 列；`init.ts` 经 `skillNewColumns` 幂等迁移；`skill.ts` 新增 `updateAnalysisFields`（不刷 `updated_at`、绕过 canonical 发布）与 `renameAnalysisCategory`（事务内批量重命名/合并）；`create`/`insertSkillDirect`/`rowToSkill` 支持 AI 字段与容错解析。
- `packages/core/src/skills/skill-category-analysis.ts`：纯逻辑 + 批处理编排（`computeSkillAnalysisContentHash`、`normalizeAnalysisCategories`、`normalizeAnalysisSummary`、`parseSkillAnalysisResponse`、`buildSkillAnalysisPrompt`、`runSkillCategoryAnalysis`）；批次串行、批间延迟、单批失败隔离、增量哈希跳过、批间取消。
- `apps/desktop/src/main/services/skill-category-analysis.ts`：主进程单飞行 job（`runSkillCategoryAnalysisJob` / `cancelCategoryAnalysis` / `isCategoryAnalysisRunning`），AI 配置经 IPC 由 renderer 传入（复用安全扫描先例）。
- IPC：`skill:analyzeCategories` / `skill:analyzeCategories:progress` / `skill:analyzeCategories:cancel` / `skill:setSkillAnalysis` / `skill:renameAnalysisCategory`，handler 在 `main/ipc/skill/analysis-handlers.ts`，注册进 `skill.ipc.ts`；preload 方法与 `onAnalysisCategoriesProgress` 订阅。
- UI：`SkillStoreView` 增 `"index"`；侧边栏「技能索引」导航；`SkillIndexView`（统计、类别分组、未分析分组、进度条、单技能类别编辑 Modal、类别重命名/合并 Modal）；分支渲染抽到 `SkillSmartViews.tsx`（保持 SkillManager 行数限额）。
- store：`skill-analysis-slice.ts`（进度状态、单飞行守卫、完成后刷新技能列表、重命名后刷新）；聚合纯服务 `services/skill-category-index.ts`。
- i18n：`nav.skillIndex` 与 `skill.analysis.*` 全部 7 个 locale。
- 索引页与详情页联动（后续演进，2026-09-01 第二批）：
  - 索引页视觉升级：技能行改为卡片（15px 名称、两行摘要、类别 chips、更新日期），分组标题加大加粗；新增搜索（名称/摘要/类别）、分析状态筛选（全部/已分析/未分析）、排序（更新时间/名称/分析时间）；有筛选或搜索时分组自动展开。
  - 详情页新增「索引分析」Tab（`SkillAnalysisPanel`，仅库内技能显示）：类别/摘要/分析时间查看，类别与摘要可编辑（复用 `setSkillAnalysis` 通道），单技能「重新分析」。
  - 单技能分析支持：`SkillAnalysisRunOptions.skillIds`（IPC 校验去重、服务端 `filterAnalysisInputsBySkillIds` 过滤，显式请求的技能绕过增量跳过）。
  - 类别编辑 Modal 抽取为共享组件 `SkillCategoryEditModal`。
- 索引→详情→返回导航修复（后续演进，2026-09-01 第三批）：从索引打开详情不再切换 storeView，详情以覆盖层渲染在保持挂载的索引视图之上（`SkillManager` index 分支），返回（`selectSkill(null)`）即恢复之前的索引状态（搜索/筛选/展开/滚动）；废弃上一批引入的 `openSkillFromSubview`（其"先切视图再选中"方案正是本缺陷根因）。
- 分析模型可选（后续演进，2026-09-01）：新增独立 `skillAnalysis` 模型路由（core `CoreAIModelRoute`/白名单、desktop `AIModelRoute`、设置"模型路由"区块自动渲染新行）；`getSkillAnalysisAIConfig` 经 `resolveRouteModel` 解析（显式路由优先 → 默认对话模型）；索引页统计区显示当前生效模型名。未刻意复用 `setScenarioModelDefault`：它会联动改写共享路由默认（skillAnalysis→mainText 会波及 Prompt 测试），故走独立路由。

## Verification

- `TEST-SA-001`（DB 集成，真实 SQLite）：`apps/desktop/tests/unit/main/skill-db-analysis.test.ts`
  - Command: `pnpm vitest run tests/unit/main/skill-db-analysis.test.ts`（apps/desktop）
  - Result: 16/16 passed；含 legacy 库加列幂等与行数据保留。
- `TEST-SA-002`（分析服务 + 归一化，注入 mock chat）：`packages/core/tests/skill-category-analysis.test.ts`
  - Command: `pnpm vitest run tests/skill-category-analysis.test.ts`（packages/core）
  - Result: 26/26 passed。
- `TEST-SA-003`（IPC 校验）：`apps/desktop/tests/unit/main/skill-analysis-ipc.test.ts`
  - Command: `pnpm vitest run tests/unit/main/skill-analysis-ipc.test.ts`
  - Result: 12/12 passed（发现并修复：显式 null 摘要被 `??` 回退为旧摘要的语义 bug）。
- `TEST-SA-004`（聚合/进度/slice/组件）：`skill-category-index.test.ts`（7）、`skill-analysis-slice.test.ts`（8）、`SkillIndexView.test.tsx`（8）
  - Result: 全部通过。
- 回归：desktop `pnpm test:run` 654 文件 / 5864 测试全过；`packages/core` 625 测试全过；`packages/shared` 53/53；desktop/core/db `tsc --noEmit` 干净；`pnpm --filter @agentshub/desktop lint` 零告警。
- 发布 harness：`pnpm verify:release:quick` **29/29 全部通过**（12.7 分钟）。过程记录：首跑 `governance-spec` 过期索引经 `pnpm spec:index` 重建后通过；`desktop-typecheck` 与 `desktop-unit-3/7` 因抽取分支时误删 `SkillSmartViews.tsx`，恢复后复验通过；`governance-file-size` 的阻断源是误放在 `apps/desktop/index.js` 的过时构建产物（非源码、全仓无引用），经确认后删除，终跑 file-size 检查通过。

- Skipped/warnings: 无（SkillManager.tsx 抽取分支后 1480 行，在限额内）。

## Analyze

- Traceability complete: yes（见 design.md Traceability）
- Conflicts/blockers resolved: 无冲突；决策按推荐项执行并记录于 proposal.md。

## Converge

- Stable workflow/knowledge/rules synced: `spec/knowledge/behavior/skills.md` 新增「AI Category Analysis Contract」与对应 Stable Scenarios。
- Issues/releases/ADRs/indexes synced: 无关联 issue；发布摘要待随版本发布补充。
- Final change destination: 发布后在 converge 阶段移入 `spec/changes/archive/`。

## Synced Docs

- `spec/knowledge/behavior/skills.md`

## Follow-ups

- 可选：新装技能后台自动分析；类别名近义归并建议。
