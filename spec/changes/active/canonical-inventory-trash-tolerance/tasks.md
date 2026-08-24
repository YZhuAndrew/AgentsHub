# Tasks

- [x] `T-CAN-001` 先补失败测试：`.trash` 游离文件下规范图读取/发布必须成功（`TEST-CAN-001`）
- [x] `T-CAN-002` 实现 `inventoryRoot()` 根级 `.trash` 目录跳过（含 `.trash` 为普通文件的边界断言）
- [x] `T-CAN-003` 跑通 packages/core 相关套件并记录结果
- [x] `T-PDC-001` 先补失败测试：onCreate 失败时 modal 不 reset 不关闭且触发 toast（`TEST-PDC-001`）
- [x] `T-PDC-002` 实现 CreatePromptModal await onCreate + 失败保留表单
- [x] `T-PDC-003` TopBar toast + i18n 键 `prompt.createFailed` 补齐 7 locale
- [x] `T-PDC-004` PROMPT_CREATE handler 同步失败降级为告警 + 单测（`TEST-PDC-002`）
- [x] `T-PDC-005` desktop 单测/lint/typecheck 全绿
- [x] `T-CAN-004` 本机 remediation：隔离安装版 `.trash` 游离文件（移动到隔离目录）
- [x] `T-ALL-001` release harness：`pnpm verify:release:quick`（第 2 次 29/29 通过）
- [x] `T-ALL-002` 更新 `implementation.md` 并完成 Converge（issue 已记 ISS-20260824-001；
  归档待发版后执行）
