# Design: skill-category-hierarchy

## 边界决策

- 路径标记法：`ai_categories: string[]` 不变，层级 = 标签值内的一个 `/`。存量平铺标签 = 仅大类，零迁移。
- 大类自由生成：prompt 只做格式引导，不做固定清单。
- 重命名路由规则：节点含子路径（有 minors 的大类）→ 批量前缀重写；平铺标签 / 小类完整路径 → 既有 `renameAnalysisCategory` 精确 IPC（保持既有测试与行为）。

## 模块与改动点

### D1 shared 纯工具（`packages/shared/utils/skill-category-path.ts` 新）

- `CATEGORY_PATH_SEPARATOR = "/"`（不导出也可）
- `splitCategoryPath(category)` → `{ major, minor? }`：首个 `/` 分隔，第一段为大类；无 `/` 则 minor 缺省。容错：段 trim。
- `matchesCategoryScope(categories, scope)`：`c === scope || c.startsWith(scope + "/")` 任一命中。
- `buildCategoryPath(major, minor?)`：minor 空 → major。
- 渲染层与测试直接复用；core 归一化独立实现（不依赖渲染语义，但规则一致）。

### D2 core（`packages/core/src/skills/skill-category-analysis.ts`）

- `normalizeAnalysisCategories` 升级：trim → 按 `/` 切段 → 段 trim、丢空 → 取前两段重join → 总长截断（`SKILL_ANALYSIS_MAX_CATEGORY_LENGTH`）→ 大小写去重 → 数量上限。导出 `SKILL_ANALYSIS_MAX_CATEGORY_DEPTH = 2` 供文档/测试。
- `buildSkillAnalysisPrompt` system 消息：类别优先输出 `"<大类>/<小类>"` 两级中文路径；大类按领域自由归纳、批内复用同一标签；小类可选细分；不超过一层 `/`；平铺亦可。

### D3 渲染层层级聚合（`services/skill-category-index.ts` 增）

```ts
SkillCategoryMinorNode { path, minor, count, skillIds }
SkillCategoryMajorNode { major, count, skillIds, minors }
buildSkillCategoryHierarchy(index: SkillCategoryIndex): SkillCategoryMajorNode[]
// 遍历 index.groups（精确路径分组），按 major 归桶；major.skillIds 去重；
// minors 按数量降序+名称排序；majors 同规则排序。
```

### D4 批量服务增补（`services/skill-category-batch.ts` 增纯函数）

- `removeCategoryScopeInCategories(categories, scope)`：移除 `matchesCategoryScope` 命中的路径。
- `renameMajorInCategories(categories, from, to)`：`from` → `to`；`from/*` → `to/*` 前缀重写；`to === from` 时原数组返回。
- 两者经既有 `applyCategoryTransformToSkills` 循环落库，零新契约。

### D5 左栏树（`SkillIndexCategoryNav.tsx` 改）

- props 增 `hierarchy`（由 view 用 `buildSkillCategoryHierarchy` 构造）；rows：大类行（chevron 折叠子树 / 名称 + 计数 / 行内重析、重命名、删除）+ 小类行（缩进，较小字号，同三操作作用于完整路径）。
- 折叠状态为组件内部 state（`Set<major>`），默认展开。
- 分布图：按 hierarchy 的 majors Top 6。

### D6 视图作用域与确认（`SkillIndexView.tsx` 改）

- `scopedSkills`：all / unanalyzed 不变；major → `matchesCategoryScope(cats, major)`；minor → 精确路径命中。
- 行内操作计数：delete/reanalyze 确认框展示「作用域内技能数」（major = 去重技能数，minor = 精确组数）。
- 删除 major：`applyCategoryTransform(removeCategoryScopeInCategories)`，完成后若当前 navSelection 命中被删作用域则回落「全部技能」（已有类似逻辑复用）。
- 重命名：平铺/小类 → 既有 modal + IPC；含子路径大类 → 既有 modal 提交后走批量前缀重写，成功后 navSelection 跟随改名。modal 的 merge 提示对两种路径均适用（目标已存在时合并）。
- `renameAnalysisCategory`（IPC）路径不动。

### D7 编辑弹窗（`SkillCategoryEditModal.tsx`）

- 仅改占位/提示文案：`输入类别名，如：写作 或 写作/博客`；hint 补充两级格式说明。功能逻辑不变（chips = 完整路径字符串，保存仍走 `setSkillAnalysis`）。

## 测试

- core：归一化新规则（多斜杠/空段/超深截断/长度/去重/上限）、prompt 关键词断言。
- shared：`splitCategoryPath` / `matchesCategoryScope` / `buildCategoryPath` 边界（无斜杠、首尾斜杠、多斜杠）。
- 渲染层：`buildSkillCategoryHierarchy`（去重计数、排序、平铺大类无 children）；批量纯函数（前缀重写、作用域移除、目标同名合并、幂等）。
- 组件：两层树渲染与折叠、大类作用域含子类、小类精确作用域、删除大类子树、大类改名前缀重写走批量、小类改名走 IPC、分布图按大类、既有用例兼容性巡检。

## 验证

- core/shared/desktop 全套 `pnpm test -- --run`、`pnpm lint`、`pnpm typecheck`、`spec:index`。
- 重建本地测试包覆盖安装。
