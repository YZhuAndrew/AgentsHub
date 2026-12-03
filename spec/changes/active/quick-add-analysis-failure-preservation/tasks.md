# Tasks

- [x] `T-QADD-001` 明确 `FR / DES / TEST / T` 变更边界（proposal/spec/design）
- [x] `T-QADD-002` 完成 `specs/desktop/spec.md` delta spec
- [x] `T-QADD-003` Analyze：核对 QuickAddModal 本地分叉（单组件不卸载 vs 上游 wrapper 重挂载）、调用方（仅 modal 一处）、测试基建（无 skill-runtime 助手，改用 configureRuntimePaths + initDatabase），无阻塞性冲突
- [x] `T-QADD-004` 先补失败测试（utils 扩展 + analysis 行为单测 + 持久化集成测试），确认按预期失败（16 failed / 10 passed）
- [x] `T-QADD-005` 实施 `quick-add-utils.ts` + `QuickAddModal.tsx` + zh/en i18n
- [x] `T-QADD-006` 单文件测试转绿（26/26 ✓）→ 全量 vitest run 5920/5920 ✓ + scoped lint ✓ + typecheck ✓
- [x] `T-QADD-007` 更新 `implementation.md` 与 `spec/knowledge/behavior/desktop.md` §8
- [x] `T-QADD-008` 刷新 change 索引（scripts/generate-spec-change-index.mjs）
