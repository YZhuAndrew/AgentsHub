# Spec Delta: desktop-prompt-crud

## Added Requirements

### `FR-PDC-001`: 新建 prompt 失败必须可见且不丢用户输入

AgentsHub desktop MUST 在新建 prompt 保存失败时保留表单全部已填内容，并以 toast
展示可读的失败原因；仅在保存成功后清空并关闭弹窗。

#### Scenario: 保存失败保留表单并提示

- **GIVEN** 用户在新建 prompt 弹窗填写了标题与正文
- **WHEN** 后端保存失败（IPC reject 或返回失败）
- **THEN** 弹窗保持打开、表单内容不变
- **AND** 出现包含失败原因的 toast 提示。

#### Scenario: 保存成功行为不变

- **GIVEN** 用户填写完整并保存成功
- **THEN** 表单清空、弹窗关闭、新 prompt 出现在列表（既有行为保持）。

### `FR-PDC-002`: DB 已提交后的工作区同步失败不得谎报创建失败

PROMPT_CREATE handler MUST 在 SQLite 事务提交成功后，将目标工作区同步异常降级为
日志告警并照常返回已创建的 prompt，不得使 IPC 调用整体 reject。

#### Scenario: 提交后同步异常

- **GIVEN** `db.create` 已成功提交
- **WHEN** `syncPrompts([id])` 抛出异常
- **THEN** IPC 正常返回已创建的 prompt
- **AND** 异常以告警日志记录（含 prompt id）。

## Modified Requirements

- None.

## Removed Requirements

- None.

## Verification

- `TEST-PDC-001`: renderer 组件/store 单测。onCreate 返回 null 或 reject 时断言
  resetForm/onClose 未被调用且 toast 被触发；成功路径断言原行为不变。
- `TEST-PDC-002`: main handler 单测。mock `syncPrompts` 抛错时断言 handler 仍返回
  created 且无未捕获异常；DB create 本身失败时断言 IPC 照常 reject。
