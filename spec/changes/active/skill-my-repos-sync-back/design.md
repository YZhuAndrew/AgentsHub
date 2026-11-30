# Design: skill-my-repos-sync-back

## 边界与所有权

| 关注点 | 归属 |
| --- | --- |
| IPC 通道名、请求/响应类型 | `packages/shared`（`constants/ipc-channels.ts`、`types/skill.ts`） |
| clone / diff / mirror / commit / push 编排 | `apps/desktop/src/main/services/skill-repo-publish.ts`（新） |
| git 子进程与鉴权 | 复用 `skill-installer-utils.ts` 的 `gitClone`（askpass PAT + `buildGitSpawnEnv` 代理）与新 `runRepoPublishGit`（同环境执行 add/commit/push/rev-parse） |
| handler 注册与输入校验 | `apps/desktop/src/main/ipc/skill/repo-publish-handlers.ts`（新），经 `skill.ipc.ts` 注册 |
| preload 暴露 | `apps/desktop/src/preload/api/skill.ts` |
| 视图路由与渲染 | `SkillStoreView` 增加 `"my-repos"`；`SkillManager.tsx` 新分支；`SkillMyReposView.tsx`（新，懒加载） |
| 侧边栏 | `SidebarSkillPanel.tsx`：顶级导航项新增；来源列表移除 `my-github` |
| 选中态归一 | `normalizeSkillStoreSourceIdForRuntime`（`cloud-store.ts`）映射 `my-github → official` |
| 发布动作与状态刷新 | skill store slice（新 `publishSkillToRepo` action + in-flight 状态），成功后经现有 `updateSkill` 写 baseline 字段 |
| 审阅对话框 | `SkillRepoPublishDialog.tsx`（新） |

## 数据与契约

### 新增 IPC 通道（`packages/shared/constants/ipc-channels.ts`）

- `SKILL_PREVIEW_REPO_PUBLISH: "skill:previewRepoPublish"`
- `SKILL_PUBLISH_TO_REPO: "skill:publishToRepo"`
- `SKILL_REPO_PUBLISH_PROGRESS: "skill:repoPublish:progress"`（main → renderer 阶段事件）

### 新增共享类型（`packages/shared/types/skill.ts`）

```ts
type SkillRepoPublishFileChangeStatus = "added" | "modified" | "deleted";
interface SkillRepoPublishFileChange { path: string; status: ...; }
interface SkillRepoPublishPreviewRequest { skillId: string; }
interface SkillRepoPublishPreview {
  skillId: string; repositoryUrl: string; branch: string; directory: string;
  baseCommitSha: string; upToDate: boolean; changes: SkillRepoPublishFileChange[];
}
interface SkillRepoPublishRequest { skillId: string; message?: string; }
interface SkillRepoPublishResult {
  skillId: string; commitSha: string; branch: string; pushed: true;
}
```

### 存储影响

零新表、零新列。推送成功后复用现有 `UpdateSkillParams` baseline 字段（同更新流程 `buildSourceBaselineFields` 语义）：`installed_directory_fingerprint = 当前本地目录指纹`、`fingerprint_algorithm` 置当前算法、`source_last_checked_at = now`、`source_last_error = null`、`source_binding_state = "bound"`。回滚 = 移除入口，不涉数据迁移。

## 发布流程（main 进程）

1. **解析**：`skillId → skill 行`；校验 `source_url` 可解析为 github.com 仓库（`parseGitRepo`）且匹配某个自定义 git-repo 来源（复用 renderer 侧同构的归一匹配在 main 侧实现为纯函数 `matchSkillRepoSource`，不 import renderer）；拒绝 linked-local（`local_repo_path` 存在且指向 canonical 之外——以 `isLinkedLocal` 判定复用 main 侧已有逻辑）。
2. **定位本地目录**：`local_repo_path`（canonical 内）或 canonical `skills/<name>`；读取前校验目录存在。
3. **clone**：`gitClone(repositoryUrl, tmp, branch)`（浅 clone，askpass 鉴权 + 代理环境 + 超时守卫复用现有实现；不用 codeload 回退——发布需要 `.git`）。
4. **diff（预览终点）**：对 `<clone>/<source_directory>` 与本地目录做递归对比（忽略 `.git`、`.prompthub`、`.DS_Store`），产出文件级变更；`upToDate = 无变更`。
5. **mirror + commit + push（推送）**：镜像本地目录到子树（新增/覆盖/删除远端多余文件）→ `git add -A` → `git status --porcelain` 为空则返回 `upToDate`（不产生空提交）→ `git commit`（身份：`git config` 全局缺省时回退 `AgentsHub <agentshub@local>`，仅 `-c` 注入，不写仓库配置）→ `git push origin HEAD:<branch>`；non-fast-forward / 鉴权失败原样透出（sanitize 后）。
6. **清理**：`fs.rm(tmp, { recursive: true, force: true })`，成功失败都执行。

阶段事件经 `SKILL_REPO_PUBLISH_PROGRESS` 发送（`stage: cloning|comparing|committing|pushing`）。

## UI 结构

- `SkillMyReposView`：顶部复用 `SkillGithubRepoSources`（props 增加插槽渲染已安装清单；浏览按钮改为深链商店）。每仓库卡片下方列出关联已安装技能：名称、更新状态徽标、"同步到仓库"按钮（`local-modified`/`conflict` 高亮，`up-to-date` 禁用但可查看预览）。
- `SkillRepoPublishDialog`：阶段进度、diff 文件清单（状态着色）、提交信息输入（默认 `Update skill <name>`）、conflict 警示条、确认推送。
- 状态刷新：推送成功 → 更新 skill 行 baseline → 重跑该技能来源检查（或直接按本地指纹置 `up-to-date`），清单与详情页徽标一致。

## 测试策略（FR → TEST）

- main 服务单测：DI 注入 `gitClone`/`runGit`/`fs`，断言 diff 纯函数（新增/修改/删除/忽略项/嵌套目录）、mirror 幂等、空 diff 不提交、non-fast-forward 错误透出、临时目录必清理、linked-local 拒绝、`source_directory` 为空（仓库根）行为。
- handler 校验：非法 `skillId`、未知技能、非 GitHub 来源 → 结构化错误。
- renderer：`normalizeSkillStoreSourceIdForRuntime("my-github") === "official"`；侧栏来源列表无 `my-github`；独立视图渲染与按仓聚合；推送成功后 baseline 字段写入与状态翻转。
- 组件：对话框 diff 渲染、conflict 警示、up-to-date 禁用。
- 边界/安全：路径穿越（`source_directory` 含 `..` 拒绝）、符号链接技能目录、超大文件清单上限、并发推送同一技能串行化。

## 兼容与回滚

- 旧持久化 `my-github` 选中态经归一函数兜底，无启动错误。
- 未推送前所有行为与现状一致；新通道仅桌面端注册，web/CLI 不暴露。
