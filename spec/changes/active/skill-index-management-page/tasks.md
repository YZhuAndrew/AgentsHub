# Tasks: skill-index-management-page

## D1 纯批量服务

- [x] T-101 单测先行：`applyCategoryTransformToSkills`（正常/部分失败/未知技能/空集合）、`addCategoryToCategories`（幂等）、`removeCategoryFromCategories`
- [x] T-102 `services/skill-category-batch.ts` 实现

## D2-D4 组件与 hook

- [x] T-111 `useSkillIndexManagement` hook（批量/删除/定向重析/toast/忙态）
- [x] T-112 `SkillIndexCategoryNav`（导航行/计数/行内操作/分布图）
- [x] T-113 `SkillIndexBatchBar`（批量条/加移弹窗/重析确认）
- [x] T-114 `SkillIndexCard` 多选复选框 + 单卡重析按钮
- [x] T-115 组件测试：导航选择、行内删除类别、批量加/移、批量重析、覆盖率/分布渲染、运行中禁用

## D5 视图重构

- [x] T-121 `SkillIndexView` 主从布局重构 + 覆盖率进度条 + 选择状态编排
- [x] T-122 更新既有 `SkillIndexView.test.tsx` 到新交互模型，保留全部既有行为断言

## i18n

- [x] T-131 `skill.analysis.*` 新键 ×7 locales

## 收敛

- [x] T-141 全套 `pnpm test -- --run` 0 失败；`pnpm lint` 0 错；`pnpm typecheck`
- [x] T-142 `pnpm spec:index` + check
- [x] T-143 implementation.md 记录落地与验证
- [ ] T-144 重新构建本地测试包并覆盖安装供用户验证
