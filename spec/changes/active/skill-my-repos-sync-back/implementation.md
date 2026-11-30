# Implementation: skill-my-repos-sync-back

## 实际落地（2026-09-08）

### T1 契约（packages/shared）

- `constants/ipc-channels.ts`：新增 `SKILL_PREVIEW_REPO_PUBLISH` / `SKILL_PUBLISH_TO_REPO` / `SKILL_REPO_PUBLISH_PROGRESS`。
- `types/skill.ts`：新增 `SkillRepoPublishFileChange(Status)`、`SkillRepoPublishPreview(Request)`、`SkillRepoPublishRequest`（含可选 `requestId`）、`SkillRepoPublishResult`（含 `pushed`，up-to-date 时为 false 且返回基线 sha）、`SkillRepoPublishProgressDetail`。

### T2 main 服务

- 新增 `apps/desktop/src/main/services/skill-repo-publish.ts`：
  - `resolveSkillPublishTarget`：source_url 必须为 github.com 仓库；branch/directory 白名单校验（拒绝 `..`、绝对路径、特殊字符），linked-local 由 handler 层拒绝。
  - `computeRepoPublishFileChanges`：本地目录 vs 仓库子树的文件级 diff（忽略 `.git`/`.prompthub`/`.DS_Store`，跳过符号链接）。
  - `previewSkillRepoPublish`：一次性浅 clone（复用 `gitClone`：askpass PAT + 代理环境 + 超时守卫；不走 codeload 回退，发布需要 `.git`）→ rev-parse 基线 → diff；只读，finally 清理临时目录。
  - `publishSkillToGitRepo`：镜像（含删除远端多余文件）→ `add -A` → `status --porcelain` 为空则不提交返回 `pushed:false` → `commit`（`git config` 缺省时回退 `AgentsHub <agentshub@local>`；`-c` 全局选项置于子命令前）→ `push origin HEAD:refs/heads/<branch>`（复用 askpass 鉴权）；non-fast-forward / 鉴权失败映射为稳定错误码并原样透出 sanitized 原因；同技能并发推送按 skillId 串行化。
  - 进度回调（cloning/comparing/committing/pushing + clone 百分比）。
- `skill-installer-utils.ts`：导出 `createGithubCloneAuth` 与 `GithubCloneAuth`（供发布服务复用 askpass 鉴权；无逻辑改动）。

### T3 IPC 与 preload

- 新增 `apps/desktop/src/main/ipc/skill/repo-publish-handlers.ts`：入参校验（非空 skillId、message 类型）、未知技能 / 目录解析失败 / linked-local（`SkillInstaller.isManagedRepoPath` 判定）分别报错；progress 经 `SKILL_REPO_PUBLISH_PROGRESS` 按 requestId 发送（sender 不可用时静默降级）。`skill.ipc.ts` 注册。
- `preload/api/skill.ts`：`previewRepoPublish` / `publishSkillToRepo`（自动补 requestId）/ `onRepoPublishProgress`。

### T4/T5 渲染层

- `skill-store-types.ts`：`SkillStoreView` 增加 `"my-repos"`；`SkillState` 增加 `repoPublishInFlight` / `previewSkillRepoPublish` / `publishSkillToRepo`。
- 新增 `stores/skill/skill-repo-publish-slice.ts`：预览直通；推送成功后 `syncSkillFromRepo` → 以本地内容重算 `installed_content_hash` + `getLocalPackageSnapshot().directoryFingerprint` 写入 baseline（`buildSourceBaselineFields`，版本非哨兵时同步 `installed_version`）并清除该技能的缓存更新状态；失败仅告警不吞掉推送结果；finally 清理 in-flight。
- `cloud-store.ts`：`normalizeSkillStoreSourceIdForRuntime` 将遗留 `my-github` 选中态归一为 `official`。
- `SidebarSkillPanel.tsx`：新增顶级导航项 `nav.myGithubRepos`（GitHub 图标、聚合计数、skillStore 能力门控）；来源列表移除 `my-github` 伪来源。
- `SkillManager.tsx` + `SkillSmartViews.tsx`：`my-repos` 视图分支（懒加载 + 过渡动画）。
- 新增 `SkillMyReposView.tsx`（页头 + 复用 `SkillGithubRepoSources` 面板 + 按仓已安装清单 + 编辑/删除/发布浮层）、`SkillRepoSyncList.tsx`（状态徽标 + 发布按钮；linked-local 不显示发布入口）、`SkillRepoPublishDialog.tsx`（预览 diff 清单、提交信息、conflict 警示、阶段进度、结果 sha）、`skill-my-repos-view-model.ts`（按 source 聚合 + 徽标状态映射纯函数）。
- 浏览入口：仓库卡片/清单「浏览技能」→ `setStoreView("store") + selectStoreSource(source.id)` 深链商店。

### i18n

- `nav.myGithubRepos`、`skill.myReposViewHint`、`skill.repoPublish*`（含 4 个阶段键）、`skill.repoSync*` 共 21 键 × 7 locale（en/zh/zh-TW/ja/fr/de/es）。

## 验证

- 新增测试 5 个文件、39 用例全绿：
  - `tests/unit/main/skill-repo-publish.test.ts`（19）：解析/校验/diff/mirror/commit/push、空 diff 不提交、non-fast-forward、鉴权失败、临时目录清理、缺失本地目录先于 clone 报错、错误分类纯函数。
  - `tests/unit/main/skill-repo-publish-ipc.test.ts`（7）：通道注册、入参校验、未知技能、linked-local 拒绝、进度事件按 requestId 发送。
  - `tests/unit/stores/skill-repo-publish-slice.test.ts`（4）：预览直通、推送成功后 baseline 重对齐 + 状态清除、in-flight 生命周期、失败不吞 in-flight 清理。
  - `tests/unit/components/skill-my-repos-view-model.test.ts`（4）：按仓聚合、branch/directory 匹配收窄、linked-local 标记、非 GitHub 来源排除。
  - `tests/unit/components/skill-repo-sync-list.test.tsx`（5）：徽标、linked-local 无发布入口、动作接线、in-flight 禁用、空渲染。
  - 增补：`renderer-runtime.test.ts`（`my-github → official` 归一）、`sidebar-skills.test.tsx`（`my-repos` 一级入口 + 聚合计数 + 商店来源列表移除断言）。
- 本次触碰文件 ESLint 0 错误；desktop `tsc --noEmit` 通过；全量 `pnpm test -- --run` 见提交前记录。
- 已知既有门禁例外（非本变更引入，均为在途未提交工作超线）：`SkillFullDetailPage.tsx`(1504)、`SkillProjectsView.tsx`(1852)、`skill-file-editor.test.tsx`(1664)。

## 决策记录

- 直接推送到来源分支（无 PR 流程）：用户场景为自有仓库，审阅对话框承担确认职责；proposal 已记录为 non-goal。
- linked-local（外部目录）技能不支持发布：其目录本身是 git 工作副本，语义不同；UI 隐藏入口 + handler 兜底拒绝。
- main 侧发布仅信任 `skill.source_url`（github.com HTTPS 强制 + 路径白名单），不读取渲染层持久化的来源配置；"仅我的仓库可发布" 的入口收敛在渲染层（`isSkillBoundToGitStoreSource`）。
- 推送成功后 baseline 写入本地指纹（而非远端快照指纹）：与 `refreshRegistrySkillBaselineIfNeeded` 语义一致，避免下一次检查误报 conflict。

## 遗留与后续

- 冲突（本地与远程同变）v1 允许尝试推送并以 non-fast-forward 错误兜底；合并式冲突解决待后续变更。
- web/CLI 不提供发布通道（无 Electron 主进程 git 能力），shared 契约已预留。
- i18n 文案在真实 UI 中过一遍语言审校。
