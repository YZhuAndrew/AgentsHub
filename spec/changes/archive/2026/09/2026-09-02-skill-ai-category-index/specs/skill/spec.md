# Spec Delta: skill

## Added Requirements

### `FR-SA-001`: AI 分析已安装技能并持久化类别

AgentsHub MUST 提供对已安装技能的 AI 分类分析：对每个被分析的技能，AI 依据 `name`、`description`、`content` 产出 1–6 个中文类别名与一句话用途摘要，并持久化到该技能的 `ai_categories`、`ai_analysis_summary`、`ai_analyzed_at` 字段。

#### Scenario: 全量分析成功

- **GIVEN** 技能库存在若干未分析技能且 AI 配置有效
- **WHEN** 用户在索引视图点击"开始分析"
- **THEN** 每个技能的 `ai_categories`（1–6 个非空中文短标签）、`ai_analysis_summary`、`ai_analyzed_at` 被写入
- **AND** 分析过程按批次上报进度（当前序号/总数、当前技能名）。

#### Scenario: AI 未配置

- **GIVEN** 用户未配置 AI 模型（缺 apiKey/apiUrl/model 任一项）
- **WHEN** 用户点击"开始分析"
- **THEN** 返回明确错误提示"需要先配置 AI 模型"，不产生任何部分写入。

#### Scenario: 单批失败不中断

- **GIVEN** 全量分析进行中且某一 AI 请求失败或返回不合法内容
- **WHEN** 该批处理结束
- **THEN** 已成功批次的技能结果保持持久化，失败批次的技能保留未分析状态并计入失败清单，任务继续处理后续批次。

### `FR-SA-002`: 增量分析只重析内容变更的技能

AgentsHub MUST 以 `sha256(name + "\n" + description + "\n" + content)` 作为内容哈希：增量分析时内容哈希与 `ai_analysis_content_hash` 一致的已分析技能 MUST 被跳过。

#### Scenario: 未变更技能被跳过

- **GIVEN** 技能 A 已分析且其内容哈希与存储值一致
- **WHEN** 用户执行增量分析
- **THEN** 技能 A 不产生 AI 调用，其分析结果不变。

#### Scenario: 内容变更后重析

- **GIVEN** 技能 B 的 content 在上次分析后被修改
- **WHEN** 用户执行增量分析
- **THEN** 技能 B 被重新分析并更新类别、摘要、时间与内容哈希。

### `FR-SA-003`: 分类索引视图

AgentsHub MUST 在 Skills 模块提供"技能索引"子视图：展示统计（总数/已分析/未分析/类别数），按 AI 类别分组展示技能（每组含计数，可展开技能列表），并提供"未分析"分组；未安装任何分析时不显示空类别。

#### Scenario: 按类别浏览

- **GIVEN** 技能库中存在已标注"写作"与"生图配图"类别的技能
- **WHEN** 用户打开索引视图并展开"写作"分组
- **THEN** 视图列出所有 `ai_categories` 包含"写作"的技能及组内计数
- **AND** 同一技能可同时出现在其归属的每个类别分组中。

### `FR-SA-004`: 类别可管理

AgentsHub MUST 支持用户手动编辑单个技能的 AI 类别（增删，含清空），并支持类别重命名与合并：重命名到一个已存在的类别名即合并（两类别下的技能并入目标类别）。

#### Scenario: 重命名合并语义

- **GIVEN** 类别"配图"与"生图"均存在
- **WHEN** 用户将"配图"重命名为"生图"
- **THEN** 原属"配图"的技能 `ai_categories` 中"配图"被替换为"生图"，重复项去重，"配图"不再存在于任何技能。

### `FR-SA-005`: 分析可取消

AgentsHub MUST 支持取消进行中的分析任务：取消后不再发起新的 AI 请求，已完成批次的持久化结果保留。

#### Scenario: 中途取消

- **GIVEN** 全量分析进行到第 5/20 批
- **WHEN** 用户点击取消
- **THEN** 第 1–5 批已写入的结果保留，第 6 批及以后不发起请求，进度状态回到空闲。

### `FR-SA-006`: 归一化约束

AgentsHub MUST 对 AI 返回的类别名做归一化：trim、丢弃空值、单类名长度上限 24 字符（超出截断）、每技能去重后最多保留 6 个、忽略模型返回的未知字段；摘要截断至 200 字符。

#### Scenario: 越界输出被收敛

- **GIVEN** 模型对某技能返回 8 个类别，其中 2 个为空、1 个超 24 字符
- **WHEN** 归一化执行
- **THEN** 空值被丢弃、超长被截断、去重后按顺序保留前 6 个有效类别。

## Modified Requirements

- None.

## Removed Requirements

- None.

## Verification

- `TEST-SA-001`: DB 集成测试（`DatabaseAdapter(":memory:")` 真实 schema）：`skillNewColumns` 迁移对旧库幂等加列；`ai_categories` JSON 序列化 round-trip；rename/merge 事务原子性（中途失败零残留）。
- `TEST-SA-002`: 分析服务单测（注入 mock chat client）：批次切分、JSON fence 剥离、非法输出跳过、增量哈希跳过、取消、单批失败继续、进度回调序号正确。
- `TEST-SA-003`: IPC handler 测试：非法输入（类型错误、空 requestId、未知字段剥离）被拒绝且错误信息带通道前缀。
- `TEST-SA-004`: 归一化与聚合纯函数测试：空/超长/重复/CJK/emoji/200 技能聚合性能边界。
