# Design: skill-github-repo-sources

## 边界决策

- 复用现有自定义来源机制：`SkillStoreSource(type: "git-repo")`、zustand `customStoreSources`、`config/marketplace-sources.json` 持久化（`replaceMarketplaceSources` 通道）、`loadStoreSource`/`addCustomStoreSource`/`toggleCustomStoreSource`/`removeCustomStoreSource`、`SkillStoreSourceEditModal`、删除确认流。
- 不改 DB schema、不加 IPC 通道、不加共享类型字段。GitHub 属性由 URL 派生（`isGitHubHost`/`parseGitRepo`，`packages/shared/utils/git-repo`），不落库。
- 新增伪来源 id `my-github`（模式同现有 `new-custom`），仅作选中态渲染分支，不进入来源存储。
- 已配置 `githubToken` 由现有抓取链路自动附带（私有仓库、分支检测无需新代码）。

## 模块与改动点

```
SidebarSkillPanel ── 新入口「我的 GitHub 仓库」(openSkillStoreSource("my-github"))
SkillStore.tsx ──── selectedStoreSourceId === "my-github" 时渲染新面板（仅一个分支）
SkillGithubRepoSources.tsx（新）─── 面板 UI：添加区 + 仓库卡片 + 全部刷新
useGithubRepoSources.ts（新）──── 面板编排 hook（复用 store 动作）
services/skill-store-source.ts ── 新增纯 helper
stores/skill/skill-registry-actions.ts ── 新增 checkSourceSkillUpdates(sourceId)
i18n/locales/*.json ×7 ─────────── skill.* 新键
```

### D1 纯 helper（`services/skill-store-source.ts`）

- `deriveGitHubRepoMeta(url)`：输入仓库链接或 `/tree/...` 深链，输出 `{ owner, repo, displayName: "<owner>/<repo>", branch?, directory? }`；基于 `parseGitRepo` + `parseGitHubTreeLocation`；解析失败抛 `INVALID_GITHUB_REPO_URL`。归一化规则与 `normalizeGitStoreSourceInput` 一致（尾斜杠剥离、`.git` 后缀处理沿用 parseGitRepo）。
- `isGitHubStoreSource(source: SkillStoreSource)`：`source.type === "git-repo"` 且 `parseGitRepo(source.url)` 的 host 为 GitHub。
- `listGitHubStoreSources(customStoreSources)`：过滤 + 按 `order`/`createdAt` 稳定排序。
- `normalizeSourceUrlForMatch(url)`：小写、剥尾斜杠用于 `source_url` 匹配。

### D2 按仓检查更新（`skill-registry-actions.ts`）

- `checkSourceSkillUpdates(sourceId)`：取该 GitHub 来源 → 过滤 `skills` 中 `source_url` 归一化匹配的已安装技能 → 逐个复用 `getInstalledSkillSourceUpdateCheck`（现有单技能检查路径，含候选解析与远端快照）→ 写入现有 `skillUpdateStatuses`。
- 匹配不到任何技能时不产生错误，返回 `{ checked: 0 }` 供 UI 提示。
- 并发与现有批量检查一致（顺序或小并发），避免对同仓库并发克隆（克隆缓存已有 per-key 串行兜底）。

### D3 面板组件

- `SkillGithubRepoSources.tsx`：props 接现有控制器值（customStoreSources、remoteStoreEntries、loadingSourceId、动作回调、t），保持与 `SkillStoreCustomSources` 相同的受控风格，便于组件测试。
- 添加区：URL 输入 → `deriveGitHubRepoMeta` 解析预填名称（可编辑）；高级折叠放分支/目录；提交走 `addCustomStoreSource(name, url, "git-repo", { branch, directory })`；成功后 `loadStoreSource(id, true)` 立即拉取。
- 卡片状态数据源：技能数 `getRemoteStoreSkillCount(remoteStoreEntries[id])`、`loadedAt`、`error`、`source.enabled`。
- 全部刷新：顺序 `await loadStoreSource(id, true)`，逐源成败以现有 toast 通道反馈。
- SkillStore.tsx 接线：`my-github` 不属于 `isSelectedSourceRemote` 判定集合，现有自动加载 effect 不会对它触发 `loadStoreSource`（实现时以测试/断言确认）。

### D4 侧边栏

- `SidebarSkillPanel` 来源列表新增固定入口（GitHub 图标 + 聚合计数 = 启用 GitHub 来源技能数之和），`openSkillStoreSource("my-github")`。

## 验证

- 单测（先写）：helper 边界（深链/SSH/尾斜杠/非 GitHub 排除/畸形输入）；`checkSourceSkillUpdates` 匹配/不误伤/空转；面板组件空态/卡片状态/动作回调。
- 既有回归：自定义来源持久化、更新检查相关用例、i18n 完整性测试、lint file-size 门。
- 覆盖率：新增/改动模块 100% 行/分支/条件。
