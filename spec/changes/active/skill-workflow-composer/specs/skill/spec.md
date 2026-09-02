# Spec Delta: skill

## Added Requirements

### `FR-SW-001`: 工作流 CRUD 与有序步骤

AgentsHub MUST 允许用户创建、编辑、删除技能工作流；工作流含名称、描述、图标与有序步骤列表，每步引用一个技能并记录该步的输入/输出约定（note）。步骤全量保存 MUST 在单事务内完成。

#### Scenario: 创建并编排工作流

- **GIVEN** 用户在"技能工作流"视图新建工作流
- **WHEN** 用户添加"写作"、"排版"两个技能为步骤并保存
- **THEN** 工作流以 position 0、1 持久化两个步骤，重开应用后顺序与备注完整保留。

#### Scenario: 输入校验

- **GIVEN** 保存请求缺名称、步骤数超过上限（200）或 position 不连续
- **WHEN** IPC 请求到达
- **THEN** 请求被拒绝并返回带通道前缀的错误，库中无半写状态。

### `FR-SW-002`: 技能删除的容错

AgentsHub MUST 保证删除被引用技能不破坏工作流：步骤的 `skill_id` 置空（FK SET NULL），保留创建时的 `skill_name` 快照；UI 将该步标记为"技能已缺失"并支持一键替换为其他技能。

#### Scenario: 删除被引用技能

- **GIVEN** 工作流步骤引用技能 A（快照名 "writer"）
- **WHEN** 用户删除技能 A
- **THEN** 工作流与步骤保留，该步 `skill_id` 为空、`skill_name` 仍为 "writer"，编辑器中显示缺失标记并可替换。

### `FR-SW-003`: 步骤重排的原子性

AgentsHub MUST 在单事务内完成步骤重排，任何失败不得留下违反 `UNIQUE(workflow_id, position)` 的中间状态或部分写入。

#### Scenario: 重排中途失败零残留

- **GIVEN** 3 步工作流执行步骤顺序调整
- **WHEN** 事务内任一语句失败
- **THEN** 全部回滚，库中顺序与重排前一致。

### `FR-SW-004`: 导出 Markdown 工作流剧本

AgentsHub MUST 支持把工作流导出为 Markdown 剧本（概述 + 逐步：技能名、用途摘要、输入/输出约定），支持复制到剪贴板；被引用技能已缺失时剧本中 MUST 以缺失标记呈现而非静默省略。

#### Scenario: 导出含缺失步骤的工作流

- **GIVEN** 工作流含"写作"（正常）与"排版"（技能已删除）
- **WHEN** 用户导出剧本并复制
- **THEN** 剪贴板内容包含全部 2 步，其中"排版"步带缺失标记，Markdown 结构完整。

## Modified Requirements

- None.

## Removed Requirements

- None.

## Verification

- `TEST-SW-001`: DB 集成测试（`DatabaseAdapter(":memory:")` 真实 schema）：CRUD、steps 级联删除（删工作流）、技能删除 SET NULL + 快照保留、重排事务原子性（注入失败回滚零残留）、position 唯一约束、100 步批量保存性能。
- `TEST-SW-002`: IPC handler 测试：非法输入（空名/越界 position/超限步骤数/未知字段剥离）拒绝且错误带通道前缀。
- `TEST-SW-003`: 导出纯函数测试：空步骤、缺失技能、Markdown 特殊字符（`#`/`|`/反引号/换行）、超长备注、CJK/emoji round-trip。
- `TEST-SW-004`: store 测试（mock `window.api`）：CRUD 与 saveSteps 的 IPC 载荷与状态更新正确。
