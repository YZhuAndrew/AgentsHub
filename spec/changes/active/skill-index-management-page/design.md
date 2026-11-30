# Design: skill-index-management-page

## 边界决策

- 零新契约：批量类别写入循环现有 `setSkillAnalysis`（renderer → `skill:setSkillAnalysis`），定向重析用现有 `startCategoryAnalysis({ skillIds, incremental: false, aiConfig })`。不改 IPC 通道、共享类型、DB。
- 数据源不变：`buildSkillCategoryIndex(skills)` 派生导航计数与分组；store 仍是唯一真相。
- 批量语义：逐技能独立成败，不中断不回滚；结束 toast 汇总 `{updated, failed}`。已含目标类别的技能在「添加」时跳过（幂等）。

## 模块拆分（遵守文件尺寸与单一职责）

```
services/skill-category-batch.ts（新，纯函数）
  applyCategoryTransformToSkills(skillIds, transform, deps) → {updated, failed}
  addCategoryToCategories / removeCategoryFromCategories
useSkillIndexManagement.ts（新 hook，编排 + toast）
  多选状态、批量加/移类别、删除类别、定向重析（含 aiConfig 解析）
SkillIndexCategoryNav.tsx（新，左栏）
  全部技能 / 类别行（计数 + 重析 + 重命名 + 删除）/ 未分析 / 类别分布条形图 / 覆盖率也可置于此
SkillIndexBatchBar.tsx（新，批量条 + 加/移类别弹窗 + 确认弹窗）
SkillIndexCard（改）——新增 selection 复选框与「重新分析」按钮
SkillIndexView.tsx（重构容器）——header（标题/分析按钮/搜索/筛选/排序/统计/覆盖率/进度）
  + flex 主体（nav aside + 内容区），展开折叠列表逻辑移除
```

### D1 纯批量服务（`services/skill-category-batch.ts`）

- `applyCategoryTransformToSkills(skillIds, transform, deps)`：deps 注入 `getSkill(id)` 与 `setSkillAnalysis(id, {aiCategories})`；逐个执行，捕获单技能错误计数；返回 `{ updated, failed }`。`transform(cats)` 为纯类别数组变换（加/移）。
- 幂等：`addCategoryToCategories(cats, c)` 已含则原数组；`removeCategoryFromCategories(cats, c)` 过滤。
- 选择纯函数注入的原因：单测无需 render store，覆盖失败分支与幂等分支 100%。

### D2 编排 hook（`useSkillIndexManagement`）

- 输入：`t`；内部取 store 的 `setSkillAnalysis`/`startCategoryAnalysis`/`skills`/`analysisProgress.running` 与 settings 的 `getSkillAnalysisAIConfig`。
- API：`batchAddCategory(ids, cat)`、`batchRemoveCategory(ids, cat)`、`deleteCategory(cat, ids)`（等价 remove + 关闭确认）、`reanalyzeSkillIds(ids)`、`batchBusy`。
- 定向重析复用现有进度通道（AnalysisProgressIndicator 不变）；运行中拒绝新的重析/批量。
- toast：批量完成 `已更新 {{count}} 个技能（{{failed}} 失败）`；重析触发走现有进度展示，无额外 toast。

### D3 左栏（`SkillIndexCategoryNav`）

- props：`index`（分组+统计）、`selectedNav`（"all" | category | "unanalyzed"）、`onSelectNav`、行内回调（重析/重命名/删除）、`t`。
- 顶部「全部技能」行（总数）；类别行：名称 + 计数徽标 + hover 行内 3 按钮（重析 RefreshCw / 重命名 PencilLine / 删除 Trash）；底部「未分析」行。
- 类别分布：Top 6 类别横向条形（count/max 比例宽），条形纯 div 宽度实现，不引图表库。
- 覆盖率进度条放在 header 统计行下方（`analyzed/total` 百分比）。

### D4 批量条（`SkillIndexBatchBar`）

- 常驻于内容区顶部，`selectedCount === 0` 时隐藏。
- 「添加到类别」：弹窗 Input（datalist 提示既有类别，允许新建）；「从类别移除」：弹窗 Select（既有类别）；两者确认后调用 hook 批量。
- 「重新分析所选」：确认弹窗（数量 + AI 成本提示）→ `reanalyzeSkillIds`。
- 「全选」作用于当前网格可见技能集合。

### D5 视图重构（`SkillIndexView`）

- header 保留现有全部元素 + 覆盖率进度条；运行中禁用 nav 重析/批量重析/卡片重析。
- 主体 `flex`：aside（nav，`w-56 shrink-0 border-r overflow-y-auto`）+ 内容区（batch bar + 网格 `xl:grid-cols-2 2xl:grid-cols-3`）。
- 交互迁移：折叠展开 → 左栏选择；「未分析组」→ 左栏「未分析」项；选中类别变化时清空多选。
- 现有弹窗（SkillCategoryEditModal、CategoryRenameModal）保持复用。

## 测试

- `tests/unit/services/skill-category-batch.test.ts`：纯函数（幂等/失败计数/空集合/未知技能）。
- `tests/unit/components/SkillIndexView.test.tsx`：按新交互模型更新（默认全部、导航选择、行内操作、批量条、卡片重析、覆盖率/分布渲染），保留搜索/筛选/排序/分析触发/模型路由/编辑类别/重命名合并全部既有断言。
- 新增 nav/批量条行为用例并入上述文件（避免碎片化）。

## 验证

- 全套 `pnpm test -- --run`、`pnpm lint`（file-size 门）、`pnpm typecheck`；`spec:index`。
- 手动：构建本地包后覆盖安装验证（用户当前在本地测试环境）。
