# Spec Delta: skill-scan-list-batch-and-link-info (skill-management)

## ADDED Requirements

### Requirement: 项目 Skill 列表提供与 Agent Skill 一致的筛选标签

项目 Skill 列表 SHALL 提供五个筛选标签：全部、已入库（在我的技能中）、未入库、复制安装、软链安装，每个标签展示按当前统计口径计算的计数，激活态与 Agent Skill 列表使用相同的视觉样式（共享 `SkillScanFilterBar`）。

#### Scenario: 筛选标签按状态过滤项目技能

- WHEN 项目扫描结果包含 2 个未入库复制安装技能与 1 个已入库软链技能
- THEN 计数分别为全部 3、已入库 1、未入库 2、复制 0、软链 1
- AND 点击「软链」后列表仅显示软链技能
- AND 点击「全部」恢复完整列表

#### Scenario: 计数口径与安装徽标一致

- WHEN 技能是 AgentsHub 管理的软链且已入库
- THEN 该技能计入「已入库」与「软链」
- WHEN 技能未入库（无论复制或软链安装）
- THEN 该技能计入「未入库」，并按外部口径不计入「复制」「软链」计数（与 Agent 列表 external 口径一致）

### Requirement: 扫描列表支持技能多选与批量操作

Agent Skill 与项目 Skill 列表 SHALL 支持通过卡片行首勾选框多选技能，并提供全选（当前可见列表）与清除选择；选中不少于一项时 SHALL 显示批量操作条（共享 `SkillScanBatchBar`）。

#### Scenario: Agent 列表批量导入未纳管技能

- WHEN 选中 1 个已纳管技能与 2 个未纳管技能并点击「导入我的技能」
- THEN `importScannedSkills` 仅收到 2 个未纳管技能（copy 模式）
- AND 完成后刷新当前平台扫描与分发状态并提示成功数量

#### Scenario: Agent 列表批量卸载需确认且跳过内置技能

- WHEN 选中含内置技能在内的 3 个技能并点击「从 Agent 卸载」
- THEN 先弹出确认框；确认后对每个非内置技能调用 `uninstallPlatformSkill`
- AND 内置技能不被卸载；完成后刷新扫描并提示成功数量

#### Scenario: 项目列表批量导入与批量移除

- WHEN 项目列表选中 2 个未入库技能并点击「导入我的技能」
  THEN `importScannedSkills` 收到这 2 个技能（copy 模式）并刷新分发状态
- WHEN 选中 2 个技能并点击「从项目移除」并确认
  THEN 对每个技能调用 `deleteLocalFileByPath` 删除文件夹并重新扫描项目

#### Scenario: 选择状态随数据变化收敛

- WHEN 切换平台/项目或重新扫描后某些选中路径已不存在
- THEN 选择集合中不存在的路径被清除，不产生悬挂选择

### Requirement: 扫描列表显示软链指向信息

当技能为软链安装且携带 `symlinkTargetPath` 时，Agent Skill 与项目 Skill 卡片 SHALL 显示软链指向（目标路径），否则不显示该行。

#### Scenario: 软链卡片显示目标路径

- WHEN 扫描结果中某技能 `installMode === "symlink"` 且 `symlinkTargetPath` 为 `/external/feishu/skills/linked-skill`
- THEN 卡片出现「软链指向：/external/feishu/skills/linked-skill」
- WHEN 技能为复制安装或没有 `symlinkTargetPath`
  THEN 卡片不出现软链指向行

### Requirement: 项目 Skill 路径显示保留来源目录

项目 Skill 卡片的路径显示 SHALL 至少保留最后三级路径（如 `.../.agents/skills/<name>`、`.../.claude/skills/<name>`），路径不足三级时显示完整路径；该规则由纯 helper `inferScannedSkillDisplayPath` 实现并被两个列表复用口径。

#### Scenario: 隐藏目录来源可见

- WHEN 技能位于 `/tmp/novel/.agents/skills/novel-auditor`
- THEN 卡片显示 `.../.agents/skills/novel-auditor`
- WHEN 技能位于 `/tmp/novel/skills/novel-auditor`
- THEN 卡片显示 `.../skills/novel-auditor`
- WHEN 路径只有两级（如 `/skills/foo`）
- THEN 显示完整路径不加分隔前缀
