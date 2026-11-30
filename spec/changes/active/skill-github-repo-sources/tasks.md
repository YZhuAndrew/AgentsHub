# Tasks: skill-github-repo-sources

## D1 纯 helper

- [x] T-101 单测先行：`deriveGitHubRepoMeta`（repo 链接 / `/tree` 深链 / 尾斜杠 / SSH / 非 GitHub / 畸形输入）、`isGitHubStoreSource`、`listGitHubStoreSources` 排序与过滤
- [x] T-102 `services/skill-store-source.ts` 实现三个 helper + `normalizeSourceUrlForMatch`

## D2 按仓检查更新

- [x] T-111 单测先行：`checkSourceSkillUpdates`（source_url 匹配命中、其他来源不受影响、无匹配空转、来源不存在）
- [x] T-112 `skill-registry-actions.ts` 实现 `checkSourceSkillUpdates`

## D3 面板

- [x] T-121 组件测试先行：空态 / 卡片（技能数、最近同步、错误、停用）/ 动作回调（浏览、刷新、检查更新、启停、编辑、删除、全部刷新）
- [x] T-122 `SkillGithubRepoSources.tsx` + `useGithubRepoSources.ts` 实现

## D4 接线与侧边栏

- [x] T-131 `SkillStore.tsx`：`my-github` 渲染分支；确认自动加载 effect 不误触发
- [x] T-132 `SidebarSkillPanel.tsx`：「我的 GitHub 仓库」入口 + 聚合计数

## i18n

- [x] T-141 `skill.*` 新键补齐 7 locales，i18n 完整性测试通过

## 收敛

- [x] T-151 全量 `pnpm test -- --run`（desktop）0 失败；`pnpm lint` 0 错（file-size 门）
- [x] T-152 `pnpm spec:index` + `spec:index:check`
- [x] T-153 implementation.md 记录实际落地与验证结果
