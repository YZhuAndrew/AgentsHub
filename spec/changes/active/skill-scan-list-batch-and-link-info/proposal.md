# Proposal: skill-scan-list-batch-and-link-info

## Why

项目 Skill（SkillProjectsView）与 Agent Skill（SkillAgentsView）两个扫描列表目前能力不对齐：

1. Agent Skill 列表有「全部/已纳管/未纳管/复制/软链」筛选标签，项目 Skill 列表只有全局搜索，无法按纳管状态与安装方式快速筛选。
2. 两个列表都不支持技能多选与批量操作（导入我的技能、从 Agent 卸载、从项目移除都只能逐个点击）。
3. 两个列表都只显示安装方式徽标，不显示软链的真实指向位置；项目 Skill 的路径被截断成 `.../skills/<name>`，看不出是 `.agents/skills/` 还是 `.claude/skills/`，无法判断技能路径来源。

## Scope

- 项目 Skill 列表新增与 Agent Skill 一致的筛选标签条（统计计数 + same pill 样式），抽成共享组件 `SkillScanFilterBar`。
- 两个列表新增技能多选：卡片行首勾选框、全选/清除、批量操作条（共享组件 `SkillScanBatchBar`）。
  - Agent Skill 批量操作：批量导入未纳管技能到我的技能、批量从 Agent 卸载（内置技能跳过；卸载需确认）。
  - 项目 Skill 批量操作：批量导入未入库技能到我的技能（copy 模式，与单技能行为一致）、批量从项目移除（删除文件夹，需确认）。
- 两个列表的技能卡片在软链安装时显示软链指向（`symlinkTargetPath`），文案「软链指向：<目标路径>」。
- 项目 Skill 卡片路径显示改为保留最后三级路径（至少能看到 `.agents/skills/<name>` / `.claude/skills/<name>`），抽成纯 helper `inferScannedSkillDisplayPath` 并补单测。

## Non-goals

- 不新增 IPC 通道、共享类型或 DB 字段：`ScannedSkill` 已携带 `installMode`、`symlinkTargetPath`、`isAgentsHubManagedLink`；批量导入复用 `importScannedSkills`，批量卸载/移除复用现有单技能 IPC 循环。
- 不改 Agent 工作台资产面板（AgentSkillAssetPanel 已有独立筛选条）。
- 不在项目 Skill 批量导入中提供 symlink 模式选择：与现有单技能导入按钮保持 copy 行为，模式选择仍走「从我的技能导入」弹窗。

## Risks

- 批量删除项目技能文件夹是不可逆文件操作：需要确认弹窗，逐技能执行并统计成功/失败，失败不中断后续技能。
- 批量卸载 Agent 技能对内置技能无效：卸载前按 `isPlatformBuiltin` 过滤并禁用按钮。
- 卡片布局从两列改三列（勾选/内容/操作）：现有布局断言随新交互模型更新，不减少行为覆盖。

## Impacted flows

项目 Skill 列表、Agent Skill 列表、批量导入我的技能、批量卸载/移除后重新扫描。
