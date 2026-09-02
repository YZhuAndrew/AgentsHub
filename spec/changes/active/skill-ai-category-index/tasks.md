# Tasks

- [x] `T-SA-001` 明确 `FR / DES / TEST / T` 变更边界（proposal/spec/design 就位）
- [x] `T-SA-002` 完成 `specs/skill/spec.md` delta spec
- [x] `T-SA-003` 完成 Analyze：无冲突、无孤立 ID、无阻塞性 `[待确认]`（见 design.md Analyze Result）
- [x] `T-SA-004` 先补失败测试，再实施数据层（迁移幂等 / JSON round-trip / rename-merge 事务）
- [x] `T-SA-005` 实施分析服务与归一化（测试先行：批次/容错/增量/取消/失败隔离/进度）
- [x] `T-SA-006` 实施 IPC 通道 + handlers + preload（测试先行：输入校验、字段剥离）
- [x] `T-SA-007` 实施索引视图 UI + store 接线 + i18n ×7（测试先行：聚合纯函数、进度订阅）
- [x] `T-SA-008` 完成验证并记录实际命令、失败和跳过项（`pnpm test -- --run`、`pnpm lint`、`pnpm verify:release:quick`）
- [ ] `T-SA-009` 更新 `implementation.md` 和稳定 workflow/knowledge/rules
- [ ] `T-SA-010` 完成 Converge 并更新 issues/releases/ADRs/索引
- [ ] `T-SA-011` 将已完成 change 移出 `active/` 并更新引用路径
