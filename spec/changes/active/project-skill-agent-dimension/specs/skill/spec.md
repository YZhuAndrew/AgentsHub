# Spec Delta: 项目 Skill 的 Agent 维度（project-skill-agent-dimension）

## ADDED Requirements

### Requirement: 项目 Skill 卡片展示 Agent 分发图标开关（2026-09-05 用户反馈改版）

项目 Skill 列表的每张技能卡片应在安装方式徽标（如「外部安装」）同一行的右侧展示一排启用 Agent 平台的图标开关：已分发到该 Agent 的图标点亮，未分发的图标置灰；点击图标直接分发或取消分发，无需打开分发弹窗。

#### Scenario: 已纳管技能的点亮与置灰

- **WHEN** 项目技能已纳管，其库技能在 `claude`、`codex` 安装状态为 true，在 `gemini` 为 false
- **THEN** 卡片渲染全部启用平台图标，`claude`、`codex` 为点亮态（aria-pressed=true），`gemini` 等为置灰态（aria-pressed=false）

#### Scenario: 点击点亮图标取消分发

- **WHEN** 用户点击已纳管技能上点亮的 `claude` 图标
- **THEN** 直接调用该库技能在 `claude` 平台的卸载，并强制刷新分发状态
- **AND** 不打开平台选择弹窗

#### Scenario: 点击置灰图标分发（已纳管）

- **WHEN** 用户点击已纳管技能上置灰的 `gemini` 图标
- **THEN** 直接以当前安装方式（copy/symlink）安装到 `gemini`，并强制刷新分发状态

#### Scenario: 目标已被外部修改

- **WHEN** 安装结果携带脏目标信息
- **THEN** 弹出既有「覆盖外部修改」确认弹窗，用户确认后才以 `overwriteDirtyTarget` 重试安装
- **AND** 用户取消时不覆盖已修改的副本

#### Scenario: 点击置灰图标分发（未纳管）

- **WHEN** 用户点击未纳管技能上任意置灰图标
- **THEN** 弹出「先导入我的技能库（copy）」确认弹窗；确认后执行导入并直接安装到所点平台
- **AND** 导入失败时不安装且报错

#### Scenario: 操作进行中的防重入

- **WHEN** 某技能在某平台上的分发操作尚未完成
- **THEN** 该图标显示进行中状态并禁用重复点击

### Requirement: 项目 Skill 列表按 Agent 分发状态筛选

项目 Skill 列表应提供与既有状态筛选标签正交的 Agent 筛选器，取值为 `all`（全部）、`undeployed`（未分发）、或某个启用平台 id；切换项目时筛选器重置为 `all`。

#### Scenario: 按具体平台筛选

- **WHEN** Agent 筛选器选中 `codex`
- **THEN** 仅已纳管且在 `codex` 安装状态为 true 的项目技能保留；未纳管技能被排除

#### Scenario: 未分发筛选

- **WHEN** Agent 筛选器选中 `undeployed`
- **THEN** 未纳管技能，以及已纳管但没有任何平台安装状态为 true 的技能保留

### Requirement: 未纳管项目技能一键分发到 Agent

对未纳管项目技能触发「分发到 Agent」时，应先弹确认说明将以 copy 模式导入我的技能库；确认后执行导入，导入成功以返回的库技能打开既有分发弹窗（`SkillQuickInstall`），导入失败时报错且不打开分发弹窗。

#### Scenario: 导入成功进入分发

- **WHEN** 用户对未纳管技能确认「导入并分发」
- **THEN** 以 copy 模式调用导入，且 `SkillQuickInstall` 收到导入返回的库技能对象
- **AND** 导入过程中按钮不可重复触发

#### Scenario: 导入失败

- **WHEN** 导入返回 0 个成功技能或抛错
- **THEN** 展示错误 toast，且不打开 `SkillQuickInstall`

### Requirement: 项目 Skill 批量分发到 Agent

批量操作条应提供「分发到 Agent」：选中的未纳管技能先批量导入（copy），随后把成功导入的技能与选中的已纳管技能一起交给既有批量部署弹窗（`SkillBatchDeployDialog`）；全部导入失败时报错且不打开弹窗。

#### Scenario: 混合选择的批量分发

- **WHEN** 选中 1 个已纳管技能与 1 个未纳管技能并触发批量分发
- **THEN** 仅未纳管技能被导入，批量部署弹窗收到两个库技能对象

#### Scenario: 批量导入全部失败

- **WHEN** 选中的技能全部导入失败
- **THEN** 展示错误提示，且不打开批量部署弹窗
