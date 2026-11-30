# Proposal: skill-my-repos-sync-back

## Why

「我的 GitHub 仓库」当前是技能商店内的一个选中态面板（伪来源 id `my-github`），定位仍是"浏览与安装"。用户希望 Skills 成为自己创建的 Skills 的管理平台：本地修改技能后，能把本地更新版本同步回自己的 GitHub 仓库，形成"仓库 ↔ 本地 ↔ 平台分发"的闭环。当前只有"仓库 → 本地"的拉取方向，没有"本地 → 仓库"的回传方向；且面板藏在商店来源列表里，作为个人技能资产管理入口层级过深。

## Scope

- **入口独立**：将「我的 GitHub 仓库」从技能商店来源列表移出，成为侧边栏独立的顶级视图（`storeView = "my-repos"`），与 Projects / Agent Skills 同级；商店来源列表中不再出现 `my-github` 伪来源，历史持久化的 `my-github` 选中态归一为 `official`。
- **视图内容**：复用现有仓库管理面板（添加/浏览/刷新/按仓检查更新/启停/编辑/删除/全部刷新），新增"该仓库已安装技能"清单，逐技能展示来源同步状态（复用现有更新状态机：`up-to-date` / `update-available` / `local-modified` / `conflict` / `source-unavailable`）。
- **本地 → 仓库同步回传（publish）**：对绑定到我的 GitHub 仓库的已安装技能：
  - **预览**：拉取仓库远端 HEAD（复用现有 askpass 鉴权与代理环境的浅 clone），按 `source_directory` 子树与本地技能目录做文件级 diff（新增/修改/删除），不出网写操作；
  - **推送**：用户在审阅对话框确认文件变更与提交信息后，镜像本地目录到仓库子树、提交、推送到来源分支，返回新 commit sha；推送成功后将技能 baseline 字段对齐当前本地内容，更新状态机回到 `up-to-date`；
  - 远端分支在检查后又有新提交导致 push 被拒（non-fast-forward）时，明确报错并引导先"检查更新"，不自动合并、不强推。

## Non-goals

- 不做 PR / 分支提案流程：直接推送到来源分支（用户场景为自有仓库，审阅对话框承担确认职责）。
- 不支持 `local_repo_path` 指向用户自有工作 clone 的 linked-local 技能发布（其目录本身就是 git 仓库，语义不同）；UI 对该类技能不提供推送入口。
- 不改安装、更新、安全扫描的既有语义；不改 DB schema；CLI / web 端不实现（无 Electron 主进程 git 通道）。
- 不做合并/冲突解决；冲突（本地与远端同时变更）时允许推送但审阅对话框必须显著警示远端也有更新，由用户自行判断（v1 不阻断，报错兜底 non-fast-forward）。

## Risks

- 推送直接修改用户远端仓库：以"预览 diff → 显式确认 → 推送"三段式降低误操作；任何 clone/commit/push 失败都原样透出并清理临时目录，本地 canonical 数据不受影响。
- 鉴权：push 需要具备写权限的 GitHub PAT（复用设置中现有 GitHub Token）；公开仓库无 token 或 token 权限不足时，git push 失败信息原样透出并提示检查 token。
- 回滚：移除视图入口与 IPC 通道即可回滚；无新存储（不落库新字段，baseline 字段复用现有列）。

## Impacted flows

侧边栏技能导航、技能商店来源列表、我的 GitHub 仓库面板、来源更新状态展示、技能目录文件写入（只读）、git clone/spawn 复用路径。
