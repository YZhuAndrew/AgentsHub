# Tasks: skill-scan-list-batch-and-link-info

- [x] T1 `services/skill-path-display.ts` + `tests/unit/services/skill-path-display.test.ts`（先写测试：3 级保留、`.../` 前缀、短路径、反斜杠、空值边界）
- [x] T2 `SkillScanFilterBar` 共享组件；`SkillAgentsView` 切换到共享组件且现有筛选测试不回归
- [x] T3 `SkillProjectsView` 接入 `SkillScanFilterBar` + 统计口径（getSkillScanStatus）+ 过滤逻辑与测试
- [x] T4 `SkillScanBatchBar` 共享组件
- [x] T5 `SkillAgentsView` 多选 + 批量导入 + 批量卸载（确认、内置跳过、部分失败统计）+ 软链指向行 + 测试（skill-agents-view-batch.test.tsx，5 用例）
- [x] T6 `SkillProjectsView` 多选 + 批量导入 + 批量移除 + 路径 3 级显示 + 软链指向行 + 测试（skill-projects-view-batch.test.tsx，6 用例）
- [x] T7 更新两个既有视图测试中被三列栅格影响的布局断言（agents 1 处、overview 1 处、targets 3 处选择器收紧）
- [x] T8 i18n 7 语言补齐 `skill.scanBatch*`、`skill.symlinkTargetLabel`（16 key × 7 locale）
- [x] T9 相关测试全绿（61 个直接相关用例）+ tsc + ESLint 零错误；全量套件结果见 implementation.md
