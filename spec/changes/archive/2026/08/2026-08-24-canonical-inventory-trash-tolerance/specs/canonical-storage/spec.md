# Spec Delta: canonical-storage

## Added Requirements

### `FR-CAN-001`: 库存遍历容忍应用自管回收站

AgentsHub MUST 在规范图库存遍历（`inventoryRoot`）中跳过 data 根目录下的 `.trash`
目录及其全部子内容，使 `.trash` 中的任意游离文件不参与清单比对，也不触发
`canonical graph file inventory count mismatch`。

#### Scenario: .trash 游离文件不阻断规范图读取与发布

- **GIVEN** 处于 `canonical-files` 权威模式的合法规范图数据根
- **WHEN** `<dataRoot>/.trash/` 下存在未申报的任意文件（如 `cache/prompt-workspace/x.md`）
- **THEN** `readPromptCanonicalGraph` 成功返回且哈希校验通过
- **AND** 经 `CanonicalPromptCoordinator.mutate()` 的 prompt 变更（create/update 等）成功提交。

#### Scenario: 根级 .trash 为普通文件仍视为完整性错误

- **GIVEN** `<dataRoot>/.trash` 是普通文件而非目录
- **WHEN** 执行库存遍历
- **THEN** 抛出完整性错误（维持既有硬校验策略，不跳过）。

## Modified Requirements

- None.

## Removed Requirements

- None.

## Verification

- `TEST-CAN-001`: packages/core 单测。在临时 data 根构造合法规范图后注入
  `.trash/cache/prompt-workspace/stray.md`，断言 `readPromptCanonicalGraph` 与
  coordinator 包装的 create 均成功；注入根级 `.trash` 普通文件时断言抛错。
  覆盖 `.trash` 目录内嵌套子目录、`.DS_Store` 与 `.trash` 并存等边界。
