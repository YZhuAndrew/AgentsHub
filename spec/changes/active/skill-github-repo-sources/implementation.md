# Implementation: skill-github-repo-sources

## Shipped

- 纯 helper（`apps/desktop/src/renderer/services/skill-store-source.ts`）：
  - `deriveGitHubRepoMeta(url)`：GitHub 仓库/tree 深链 → `{ owner, repo, displayName, repositoryUrl, branch?, directory? }`，非 GitHub host 抛 `INVALID_GITHUB_REPO_URL`；
  - `isGitHubStoreSource(source)` / `listGitHubStoreSources(sources)`（按 order/createdAt 稳定排序）；
  - `normalizeSourceUrlForMatch(url)` 与 `isSkillBoundToGitStoreSource(skill, source)`：host/owner/repo 归一化匹配 + branch 精确匹配 + directory 子树匹配。
- Store 动作（`stores/skill/skill-registry-actions.ts` + `skill-store-types.ts`）：
  - `checkSourceSkillUpdates(sourceId)`：按 `isSkillBoundToGitStoreSource` 过滤已安装技能，复用 `getInstalledSkillSourceUpdateStatus` + 有限并发（3），**合并**写入 `skillUpdateStatuses`（不覆盖其他技能状态）；与 `checkAllSkillUpdates` 共用 `isCheckingAllUpdates` 互斥；来源不存在/无关联技能安全返回 0。
  - `addCustomStoreSource` 返回新来源 id（原来 void），新增 `options.selectAfterAdd: false` 保持当前选中（面板添加后停留在面板）。
- 面板（`components/skill/SkillGithubRepoSources.tsx`）：粘贴 URL 实时解析预填 owner/repo 展示名（可改），高级折叠放分支/目录；仓库卡片显示技能数/最近同步时间/错误状态/启停徽标，操作：浏览、检查更新、刷新、启停、编辑、删除；「全部刷新」按钮。
- 编排 hook（`components/skill/useGithubRepoSources.ts`）：添加（`addCustomStoreSource(selectAfterAdd:false)` → `loadStoreSource(id, true)` → toast）、顺序刷新全部启用 GitHub 来源、按仓检查更新（toast 汇总）。
- 接线：
  - `SkillStore.tsx`：`selectedStoreSourceId === "my-github"` 时渲染面板（替换 FilterBar + 目录滚动区），编辑/删除等 `SkillStoreOverlays` 保持全局渲染不受影响；
  - `skill-store-view-model.ts`：`my-github` 标题/提示分支（不进目录、无刷新按钮）；
  - `SidebarSkillPanel.tsx`：来源列表新增「我的 GitHub 仓库」入口（GitHub 图标 + 启用来源技能数聚合，未加载时隐藏计数）。
- i18n：`skill.*` 新增 23 键 × 7 locales（en/zh/zh-TW/ja/fr/de/es），插在 `addStoreSource` 后，diff 最小化。

## 未改动（按设计边界）

- DB schema、IPC 通道、共享类型字段均未改动；来源仍存 `customStoreSources` + `config/marketplace-sources.json`。
- 非 GitHub git 来源、marketplace-json、local-dir 来源的现有体验不变。

## Verification

- 新增/扩展测试（先写后实现）：
  - `tests/unit/services/skill-store-source.test.ts`：+12 用例（深链/SSH/尾斜杠/.git/非 GitHub/畸形输入、来源筛选排序、技能归属匹配含 branch/directory 约束）；
  - `tests/unit/stores/skill-store-source-scoped-check.test.ts`：4 用例（按仓过滤+合并状态、未知来源/无关联空转、失败不中断且保留旧状态、互斥忙标志）；
  - `tests/unit/components/SkillGithubRepoSources.test.tsx`：8 用例（空态、解析预填、名称覆盖、非 GitHub 拒绝、卡片状态与全部动作、停用态、全部刷新、忙态禁用）。
- 全量验证：`pnpm test -- --run`（desktop 全套）、`pnpm lint`（0 警告）、`pnpm typecheck`（通过）。结果见提交说明。

## 阻塞修复（非本变更引入）

- 全套测试首跑发现 `skill-store-agent-local-source.test.ts` 第二个用例失败：同文件前一个用例与它共用技能 id `skill-local-writer`，`skill-source-update-clone-reuse` 变更引入的模块级检查结果缓存（120s TTL，按 skillId 键控）跨用例泄漏，第二个用例命中陈旧缓存拿到 `.claude` 源的检查结果。
- 修复：在共享测试 helper `tests/unit/stores/skill-store-source-helpers.ts` 的 `resetSkillStore()` 中调用 `resetInstalledSourceCheckCacheForTests()`（clone-reuse 变更为此导出的钩子），恢复测试隔离。生产行为未改动；修复归属 `skill-source-update-clone-reuse` 变更的回归，此处仅解除门禁阻塞。

## Follow-ups

- 面板内编辑复用现有 `SkillStoreSourceEditModal`（字段与校验通用），未做 GitHub 专属编辑表单。
- 「按仓检查更新」依赖来源已加载（远端条目在 `remoteStoreEntries`），候选解析失败按 failed 计数，与批量检查语义一致。
