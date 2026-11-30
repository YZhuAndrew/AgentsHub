# Proposal: project-skill-agent-dimension

## Why

项目 Skill 视图（SkillProjectsView）目前只有项目维度：用户可以看到某个项目目录里有哪些技能，但看不到每个技能已经分发到了哪些 Agent，也不能按 Agent 筛选；未纳管的项目技能必须先手动「导入我的技能」再点「分发」，两步操作之间没有引导。Agent 维度的管理能力（浏览、筛选、分发、卸载）只存在于 Agent Skill 视图和工作台资产面板的目标侧。

## Scope

- 项目 Skill 每张卡片在安装方式徽标行右侧展示启用 Agent 平台的图标开关（CC-Switch 风格）：已分发点亮、未分发置灰，点击图标直接分发/取消分发；2026-09-05 按用户反馈由「只读徽章」改版为「可点击开关」。
- 项目 Skill 列表新增「按 Agent 分发状态」筛选下拉：全部 Agent / 未分发 / 各启用平台；与既有状态筛选标签（全部/已纳管/未纳管/copy/symlink）正交组合。
- 未纳管项目技能支持一键「分发到 Agent」：确认弹窗说明将先以 copy 模式导入我的技能库，导入成功后打开既有 `SkillQuickInstall` 选择目标 Agent；导入失败不开弹窗并报错。
- 批量操作条新增「分发到 Agent」：选中的未纳管技能先批量导入（copy），成功后连同已纳管技能一起交给既有 `SkillBatchDeployDialog` 批量选择平台；部分导入失败时提示并只带成功的技能进入分发。

## Non-goals

- 不新增 IPC 通道、共享类型或 DB 字段：分发状态复用 `getMdInstallStatusBatch` 既有返回（store 原本只保留布尔聚合，本次保留 per-platform 明细）；导入与分发复用 `importScannedSkills` / `installMd` / `installMdSymlink`。
- 不为未纳管技能伪造 Agent 部署状态：Agent 目录中未经 AgentsHub 分发的技能不在项目视图的 Agent 维度里追踪，这类内容仍由 Agent Skill 视图浏览（避免为「按名字猜测」的匹配买单）。
- 不改 Agent Skill 视图与 Agent 工作台资产面板：它们的目标侧已有各自的筛选与分发能力。
- 不提供「跳过导入直接按路径拷贝到 Agent 目录」的通道：那会绕开库技能的更新、状态与安全审查边界。
- 不在本次加入 AI 大类/小类筛选（备选解读，待用户确认后另起或追加任务）。

## Risks

- 导入是不可省略的副作用：确认弹窗必须明确「先导入我的技能库（copy）」；导入失败时不得打开分发弹窗。
- 批量导入部分失败：沿用既有批量导入的部分失败统计口径（成功继续、失败计数提示），只把成功导入的技能送入分发弹窗。
- store 新增状态字段 `deployedPlatformsBySkillId`：与 `deployedSkillNames` 同源同生命周期（同一次 `getMdInstallStatusBatch` 刷新写入），不引入第二次平台扫描。

## Impacted flows

项目 Skill 列表（筛选、徽章、单/批分发入口）、我的技能库（导入）、Agent 分发（QuickInstall / 批量部署弹窗）、分发后的部署状态刷新。
