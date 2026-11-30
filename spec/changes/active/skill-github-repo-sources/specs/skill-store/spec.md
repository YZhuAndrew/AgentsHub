# Spec Delta: skill-store（技能市场来源）

## ADDED Requirements

### Requirement: 我的 GitHub 仓库管理面板

技能市场 MUST 提供「我的 GitHub 仓库」管理面板（选中态 id `my-github`），聚合全部 URL 属于 GitHub 主机的自定义 `git-repo` 来源，支持添加、浏览、刷新、启停、编辑、删除。非 GitHub 主机的自定义来源 MUST NOT 出现在该面板中。

#### Scenario: 添加 GitHub 仓库来源

- **WHEN** 用户在面板中粘贴 `https://github.com/<owner>/<repo>` 或其 `/tree/<branch>[/<dir>]` 深链并确认
- **THEN** 系统以 `git-repo` 类型创建自定义来源，展示名预填为 `<owner>/<repo>`（可改），分支与目录从深链解析（可改）
- **AND** 该来源进入现有自定义来源持久化（`config/marketplace-sources.json`），行为与现有自定义商店来源一致

#### Scenario: 非 GitHub 来源不进入面板

- **WHEN** 存在 URL 为自托管 Git 或本地目录的自定义来源
- **THEN** 该来源不出现在「我的 GitHub 仓库」面板，仍出现在现有自定义商店列表

#### Scenario: 空态引导

- **WHEN** 尚无任何 GitHub 来源
- **THEN** 面板显示空态与添加入口

### Requirement: 仓库卡片状态可见性

面板中每个仓库卡片 MUST 展示：技能数、最近一次同步时间（有记录时）、最近一次同步错误（有记录时）、启用状态；并提供浏览、刷新、检查更新、启停、编辑、删除操作，语义与现有自定义来源一致。

#### Scenario: 同步失败可见

- **WHEN** 某来源最近一次刷新失败（`remoteStoreEntries[id].error` 存在）
- **THEN** 对应卡片展示错误状态

#### Scenario: 全部刷新

- **WHEN** 用户点击「全部刷新」
- **THEN** 面板顺序刷新全部启用的 GitHub 来源，禁用来源跳过，逐源反馈结果

### Requirement: 按仓库检查已安装技能更新

面板 MUST 支持对单个 GitHub 仓库来源执行更新检查：仅对该仓库下已安装技能（按归一化 `source_url` 匹配该来源 URL）执行现有来源检查路径，结果写入现有更新状态；不改变其他来源技能的状态。

#### Scenario: 按仓检查命中

- **WHEN** 已安装技能 A、B 的 `source_url` 归一化后等于仓库来源 URL，技能 C 属于其他来源
- **WHEN** 用户对该仓库执行「检查更新」
- **THEN** 仅 A、B 执行来源检查并更新状态，C 状态不变

#### Scenario: 无匹配技能空转

- **WHEN** 该仓库来源下没有已安装技能
- **THEN** 检查结束并提示未发现关联技能，不产生错误状态

### Requirement: 侧边栏入口

侧边栏技能来源列表 MUST 新增「我的 GitHub 仓库」入口，显示启用 GitHub 来源的技能数聚合；点击后打开面板。入口行为遵循现有来源导航语义（选中态切换，不影响已选技能）。

#### Scenario: 聚合计数

- **WHEN** 两个启用的 GitHub 来源目录分别含 3 与 5 个技能
- **THEN** 侧边栏入口显示计数 8；禁用来源不计入
