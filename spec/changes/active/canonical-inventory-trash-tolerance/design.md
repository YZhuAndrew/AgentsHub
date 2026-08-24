# Design

<!-- traceability: enforced -->

## `DES-CAN-001`: 库存遍历跳过根级 .trash

`packages/core/src/prompt-canonical-import.ts` 的 `inventoryRoot()` 已按同一约定跳过
`.versions`、`agent-appearance`、`operations` 等应用自管根级目录。新增一条同型分支：
`relativePath === ".trash"` 且为目录时整体跳过（不入队列、不进清单）。根级 `.trash`
为普通文件时不命中该分支，落入既有未知文件路径继续硬失败，维持完整性策略。
单点修改同时覆盖启动 bootstrap、规范图读取与全部 coordinator 包装的变更路径。

### `DES-PDC-001`: 失败可见化与提交后同步降级

- `CreatePromptModal` 的 `onCreate` prop 类型改为 `(data) => Promise<Prompt | null>`；
  `handleSubmit` await 结果：成功（非 null）才 `resetForm()+onClose()`；失败保留表单并
  经 `useToast` 展示 `prompt.createFailed`（插值真实原因）。
- `TopBar.handleCreatePrompt` catch 分支改为 toast 提示 + console.error + 返回 null
  （返回值语义不变）。i18n 键 `prompt.createFailed` 补齐 7 个 locale。
- `prompt.ipc.ts` PROMPT_CREATE：`syncPrompts([created.id])` 包 try/catch，异常记
  告警日志后照常 `return created`；`db.create(data)` 本身的异常保持原样向上抛。

## Affected Areas

- Data model: 无 schema 变更。
- IPC / API: PROMPT_CREATE 失败语义收窄（仅 DB/校验失败才 reject）；preload/renderer 契约不变。
- Filesystem / sync: `.trash` 子树不再进入规范图清单比对；工作区同步失败只影响文件落盘，不影响 DB。
- UI / UX: 新建弹窗失败态可见、内容保留；成功路径交互不变。

## Tradeoffs

- 跳过整个 `.trash` 子树 vs 逐项申报：选择前者——回收站内容按定义不属于清单，
  与 `.versions`/`agent-appearance` 既有约定一致，且避免未来 trash 结构变化再次破坏校验。
- toast 放在 TopBar 而非 store：store 保持纯状态职责，TopBar 是既有错误处理归属点。

## Failure And Rollback

- External boundary: 规范图发布（fs 写入）、SQLite 事务、IPC 边界。
- Partial failure behavior: DB 提交成功后的 fs 同步失败仅告警，不回滚、不谎报失败；
  发布失败仍整体回滚（既有行为）。
- Recovery/rollback: 各改动独立可回退；本机隔离文件可移回原位恢复原状。

## Analyze Result

- Requirement links: `FR-CAN-001`→`DES-CAN-001`→`TEST-CAN-001`→`T-CAN-*`；
  `FR-PDC-001/002`→`DES-PDC-001`→`TEST-PDC-001/002`→`T-PDC-*`。
- Verification links: 见 specs 两个域文件的 Verification 段。
- Blocking conflicts: 无（与既有 `.DS_Store` 容忍约定同向）。
- Unresolved `[待确认]`: 无。

## Traceability

| Requirement         | Design               | Verification         | Task             |
| ------------------- | -------------------- | -------------------- | ---------------- |
| `FR-CAN-001`        | `DES-CAN-001`        | `TEST-CAN-001`       | `T-CAN-001..003` |
| `FR-PDC-001`        | `DES-PDC-001`        | `TEST-PDC-001`       | `T-PDC-001..003` |
| `FR-PDC-002`        | `DES-PDC-001`        | `TEST-PDC-002`       | `T-PDC-004`      |
