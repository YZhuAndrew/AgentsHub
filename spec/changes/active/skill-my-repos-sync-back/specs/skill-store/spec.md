# Spec Delta: skill-store（我的仓库视图与本地回传）

## ADDED Requirements

### Requirement: 我的仓库独立视图

技能桌面端 MUST 提供独立的「我的 GitHub 仓库」视图（`storeView = "my-repos"`），由侧边栏顶级导航项进入，能力受 `skillStore` 运行时开关约束。技能商店来源列表 MUST NOT 再包含 `my-github` 伪来源；持久化中的 `my-github` 选中态 MUST 在运行时归一为 `official`。

#### Scenario: 从侧边栏进入独立视图

- **WHEN** 用户点击侧边栏「我的 GitHub 仓库」导航项
- **THEN** 主区域切换为我的仓库视图，原选中技能被清空，不切换到商店视图

#### Scenario: 商店来源列表不再包含 my-github

- **WHEN** 用户展开侧边栏技能商店分组
- **THEN** 来源列表只包含内置商店与自定义来源，不出现「我的 GitHub 仓库」条目

#### Scenario: 历史选中态归一

- **WHEN** 持久化状态中 `selectedStoreSourceId` 为 `my-github`（旧版本遗留）
- **THEN** 运行时归一为 `official`，应用启动后不出现指向不存在选中态的商店页面

#### Scenario: web 能力开关下不显示

- **WHEN** 运行时不具备 `skillStore` 能力（web 构建）
- **THEN** 侧边栏不出现该导航项，`my-repos` 视图不可达

### Requirement: 视图聚合仓库管理与已安装技能清单

我的仓库视图 MUST 包含现有仓库管理面板的全部能力（添加、浏览、刷新、按仓检查更新、启停、编辑、删除、全部刷新），并新增按仓库聚合的"已安装技能"清单：每个技能展示名称与来源同步状态徽标（复用现有来源更新状态）。

#### Scenario: 已安装技能按仓库聚合

- **WHEN** 技能 A、B 的 `source_url` 匹配仓库 R（host/owner/repo/branch/directory 归一匹配），技能 C 匹配仓库 S
- **THEN** 仓库 R 卡片下仅列出 A、B，仓库 S 卡片下仅列出 C；未匹配任何我的仓库的技能不出现在清单中

#### Scenario: 浏览入口深链商店

- **WHEN** 用户点击仓库卡片的浏览操作
- **THEN** 打开技能商店并选中该仓库对应的自定义来源（沿用现有来源选中与加载语义）

### Requirement: 发布预览（本地 → 仓库 diff）

对绑定到我的 GitHub 仓库的已安装技能，用户 MUST 能发起"同步到仓库"预览：系统以远端分支 HEAD 为基线，按 `source_directory` 子树与本地技能目录做文件级对比，返回新增/修改/删除清单；预览 MUST NOT 产生任何写操作（不提交、不推送）。

#### Scenario: 本地有修改的预览

- **WHEN** 技能 A 本地目录相对仓库子树新增 1 个文件、修改 1 个文件
- **THEN** 预览返回 `{ added: [该文件], modified: [该文件], deleted: [] }` 与基线 commit sha，仓库与本地均不变

#### Scenario: 无差异

- **WHEN** 技能本地内容与仓库子树完全一致
- **THEN** 预览返回空变更清单与 `upToDate: true`，推送入口不可用

#### Scenario: 预览不落地

- **WHEN** 预览执行后用户取消
- **THEN** 远端仓库无新提交，本地技能目录内容不变，临时 clone 目录被清理

### Requirement: 发布推送（确认后提交并推送）

预览确认后，系统 MUST 将本地技能目录镜像到仓库 `source_directory` 子树（含删除远端多余文件）、以用户确认或默认的提交信息创建提交、推送到来源分支，并返回新 commit sha。推送成功后 MUST 将该技能的 baseline 字段（`installed_directory_fingerprint`、`fingerprint_algorithm`、`source_last_checked_at`、`source_last_error`、`source_binding_state`）对齐当前本地内容，使后续来源检查回到 `up-to-date`。本地 canonical 目录 MUST NOT 被推送流程修改。

#### Scenario: 推送成功

- **WHEN** 用户审阅 diff 并确认推送技能 A（branch `main`，directory `skills/a`）
- **THEN** 远端 `main` 出现一个新提交，`skills/a` 子树与本地目录一致，应用显示新 commit sha 并刷新技能状态为 `up-to-date`

#### Scenario: 远端文件删除同步

- **WHEN** 本地目录相对仓库子树缺少文件 X（本地已删除）
- **THEN** 推送提交删除远端 X，审阅对话框在预览时已将 X 列入删除清单

#### Scenario: non-fast-forward 拒绝

- **WHEN** 推送时远端分支已含预览之后的新提交，push 被拒
- **THEN** 系统报错并提示先执行检查更新，不自动合并、不强推、不重试；临时 clone 清理

#### Scenario: 鉴权失败透出

- **WHEN** 用户未配置具备写权限的 GitHub PAT 或 token 过期
- **THEN** 推送失败，错误信息包含 git 远端拒绝原因，并提示检查设置中的 GitHub Token；本地与远端数据均不变

### Requirement: 发布入口边界

发布入口 MUST 仅对同时满足以下条件的技能可用：来源于我的 GitHub 仓库（host/owner/repo 匹配某启用或停用的自定义 git-repo GitHub 来源）、内容存储在应用 canonical 技能目录（非 linked-local）。linked-local 技能与无法解析来源目录的技能 MUST NOT 展示推送入口。

#### Scenario: linked-local 不提供推送

- **WHEN** 技能 L 的 `local_repo_path` 指向用户自有 git clone（linked-local 绑定）
- **THEN** L 的清单行不展示"同步到仓库"入口，并显示不支持原因

#### Scenario: 冲突状态警示

- **WHEN** 技能 K 的来源更新状态为 `conflict`（本地与远端均有变更）
- **THEN** 推送入口可用，但审阅对话框显著提示远端也有更新、推送将被拒绝或产生分歧，建议先检查更新
