# Implementation: skill-category-hierarchy

## Shipped

- shared（`packages/shared/utils/skill-category-path.ts` 新）：`splitCategoryPath`（首 `/` 分隔、段 trim、无小类时 minor 缺省、超深遗留路径保留余段）、`buildCategoryPath`、`matchesCategoryScope`（精确或 `scope/` 前缀命中）。Node test runner（shared 包用 `node --test`，非 vitest），覆盖 100% 行/分支。
- core（`packages/core/src/skills/skill-category-analysis.ts`）：
  - `SKILL_ANALYSIS_MAX_CATEGORY_DEPTH = 2`；
  - `normalizeAnalysisCategories` 升级：按 `/` 切段 → 段 trim 丢空 → 截取前两段 → 重join → 总长截断（24）→ 大小写去重 → 数量上限（6）；全空段条目丢弃；
  - 分析 prompt 改为引导「大类/小类」两级格式（大类按领域自由归纳、批内复用、小类可选、至多一层 `/`），平铺仍合法。
- 渲染层：
  - `services/skill-category-index.ts` 增 `buildSkillCategoryHierarchy`：平铺组 → 两层树（大类计数 = 去重技能数；minors 按完整路径聚合；两级按数量降序 + zh 名称排序）。
  - `services/skill-category-batch.ts` 增纯函数 `removeCategoryScopeInCategories`（按作用域删除精确 + 子树路径）与 `renameMajorInCategories`（前缀重写、目标同名自然合并、同值幂等）。
  - `useSkillIndexManagement.ts` 增 `batchRemoveCategoryScope` / `renameCategoryMajor`（复用既有批量循环 + toast）。
  - `SkillIndexCategoryNav.tsx`：两层树（大类行 chevron 折叠/展开子树 + 行内三操作；小类行缩进 compact + 同三操作作用于完整路径）；分布图改为按大类聚合 Top 6；chevron 与 label 拆分为兄弟按钮避免非法 DOM 嵌套。
  - `SkillIndexView.tsx`：作用域过滤改 `matchesCategoryScope`（大类含全部子路径技能，小类精确）；删除/重析确认计数取层级节点技能数；删除走作用域移除，删除后导航按前缀匹配回落「全部技能」；重命名路由——含子路径的大类走批量前缀重写（成功后 navSelection 前缀跟随改名），平铺标签与小类路径沿用 `renameAnalysisCategory` 精确 IPC（合并提示通用）。
  - `SkillCategoryEditModal.tsx`：占位文案更新为「输入类别名，如：写作 或 写作/博客」。
- i18n：`skill.analysis.categoryInputPlaceholder` ×7 locales 更新。

## 未改动

- DB schema、IPC 通道、共享类型字段零改动（层级编码在标签值内）。
- 详情页分析 Tab、批量条「从类别移除」的既有语义不变（后者按完整路径精确移除）。

## Verification

- 测试先行：shared 新文件 12 用例（node:test，100% 行/分支）；core 归一化 +6 用例（多斜杠/超深截断/全空段/总长截断/平铺与子路径共存）+ prompt 断言；desktop 纯函数 +9 用例（作用域删除/前缀重写/合并/幂等）+ 组件 +5 用例（两层树渲染、大类作用域含子类、小类精确、折叠、子树删除、大类改名走批量且不走 IPC）。
- 全量：core 642 ✓、shared 65 ✓、desktop 全套 `pnpm test -- --run`、`pnpm lint`、`pnpm typecheck`、`spec:index:check`（结果见提交说明）。

## Follow-ups

- 存量含 `/` 的标签（如有）会被解释为层级；如遇个别误归类，用行内重命名/删除收拾即可，无数据风险。
- 存量技能要长出小类需手动跑一次「开始分析」（内容哈希未变时增量分析不会重跑）。
