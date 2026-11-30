# Tasks: skill-category-hierarchy

## D1 shared 纯工具

- [x] T-101 单测先行：`splitCategoryPath`（平铺/两段/多段/空串）、`matchesCategoryScope`（精确/前缀/不命中）、`buildCategoryPath`
- [x] T-102 `packages/shared/utils/skill-category-path.ts` 实现

## D2 core

- [x] T-111 单测先行：归一化（多斜杠、空段、超深截断、长度截断、去重、数量上限）、prompt 含层级格式说明
- [x] T-112 `normalizeAnalysisCategories` 升级 + prompt 更新 + `SKILL_ANALYSIS_MAX_CATEGORY_DEPTH`

## D3-D4 渲染层纯函数

- [x] T-121 单测先行：`buildSkillCategoryHierarchy`（去重计数/排序/平铺大类/多子类）
- [x] T-122 单测先行：`removeCategoryScopeInCategories` / `renameMajorInCategories`（前缀重写/同名合并/幂等）
- [x] T-123 实现两处纯函数

## D5-D7 UI

- [x] T-131 `SkillIndexCategoryNav` 两层树 + 折叠 + 分布图按大类
- [x] T-132 `SkillIndexView` 作用域/确认计数/删除与改名路由
- [x] T-133 `SkillCategoryEditModal` 文案
- [x] T-134 组件测试：树渲染折叠、大类作用域、删除子树、大类改名走批量、小类改名走 IPC
- [x] T-135 i18n 文案更新 ×7 locales

## 收敛

- [x] T-141 全套 `pnpm test -- --run`（core/shared/desktop）0 失败；lint；typecheck
- [x] T-142 `pnpm spec:index` + check
- [x] T-143 implementation.md
- [ ] T-144 重建本地测试包覆盖安装
