# Implementation: skill-source-update-clone-reuse

## Shipped（2026-09-02）

### ② 检查结果短 TTL 复用（渲染层）

- `apps/desktop/src/renderer/stores/skill/skill-registry-actions.ts`
  - 新增模块级 `installedSourceCheckCache`（Map<skillId, {check, localUpdatedAt, cachedAt}>）与导出常量 `INSTALLED_SOURCE_CHECK_REUSE_TTL_MS = 120_000`、测试钩子 `resetInstalledSourceCheckCacheForTests` / `getInstalledSourceCheckCacheSizeForTests`。
  - `getInstalledSkillSourceUpdateCheck` 成功路径写入缓存（`recordUnavailableRegistryCheck` 失败路径不缓存）。
  - `updateInstalledSkillFromSource` 先读缓存（TTL 内且 `updated_at` 一致才命中）；未命中重查时透传 `options.requestId`（修复重查进度事件因无 requestId 被丢弃的问题）；更新成功（status=updated）后显式清除缓存。

### ③ 主进程 git 克隆缓存

- 新文件 `apps/desktop/src/main/services/skill-git-clone-cache.ts`：
  - `withCachedSkillRepoClone(input, read, deps?)`：key=`host/owner/repo/branch`（归一小写、空 branch 归一 HEAD）；per-key 串行；TTL 5 分钟（`SKILL_CLONE_CACHE_TTL_MS`）内复用同一暂存目录；条目上限 4（`SKILL_CLONE_CACHE_MAX_ENTRIES`，淘汰最旧空闲）；目录缺失→重新克隆；缓存读取失败→作废该条目并回退一次全新克隆（重试的克隆/读取错误原样上抛）；克隆失败不缓存、清理目录、抛原始错误；空闲超时 setTimeout 自毁；首次使用前按 mtime 清扫 >2×TTL 的遗留目录（进程崩溃自愈）；缓存根=`getCacheDir()/skill-clone-cache`。
  - `clearSkillCloneCache()` 供测试与后续清理入口。
- `apps/desktop/src/main/services/skill-installer-remote-package.ts`：`withRemoteGitSkillPackage` 与 `saveRemoteGitSkillPackage` 的 mkdtemp+clone+finally-rm 块替换为 `withCachedSkillRepoClone`；`cloning-repository` 阶段事件移入缓存模块（仅在真实克隆前发出，缓存命中不误报）。`getRemoteGitSkillPackageFingerprint` 经 `withRemoteGitSkillPackage` 自动获益。

### ④ 阶段文案

- `SkillStoreUpdateReviewDialog` 新增可选 `progressLabel` prop；isLoading 时在转圈图标旁渲染（truncate + title）。
- `SkillFullDetailPage` 用既有 `formatSourceUpdateProgressLabel(sourceUpdate.progress, t)` 计算并传入（复用既有 i18n key，未新增文案；安全确认弹窗为通用 ConfirmDialog 封装，本次不改，见 design.md）。

## Verification

- 新增测试：
  - `apps/desktop/tests/unit/main/skill-git-clone-cache.test.ts`：13 用例（key 归一 / 单次克隆复用 / TTL 过期 / 目录消失 / 中毒读取作废回退 / 回退克隆失败透传 / 失败克隆不缓存 / 同 key 并发串行 / 上限淘汰 / 淘汰定时器 / 活跃读取延期淘汰 / stale sweep / clear）。
  - `apps/desktop/tests/unit/stores/skill-store-source-check-reuse.test.ts`：5 用例（预览后应用复用零二次解析 / 成功后清缓存 / updated_at 变更失效 / TTL 过期失效 / 未命中透传 requestId）。
  - `apps/desktop/tests/unit/components/skill-store-update-review-dialog.test.tsx`：3 用例（loading 显示文案 / 无文案不渲染 / 结束后隐藏）。
- 回归更新：`skill-installer-remote-package.test.ts` 的 fs mock 改为 importOriginal 保留真实 stat/mkdir/readdir（克隆缓存需要），4 处「用完即删」断言更新为缓存保留语义（成功流不 rm、克隆成功但目录选择失败不 rm）。
- 结果：desktop 全量套件 5983–5984 通过、0–2 个 flaky 失败，flaky 位于 `agents-workspace` / `skill-store-agent-local-source`（与 git 来源更新无交集，单独重跑全绿，且属并行 `skill-github-repo-sources` 工作流的活跃编辑区）。本变更相关文件全部通过：clone-cache 13、check-reuse 5、dialog 3、remote-package 18、相邻 7 文件 111。
- `pnpm lint`（含 file-size 门）、`tsc --noEmit`、`spec:index:check`、`spec:traceability` 全部通过。

## Notes

- 一次「使用来源版本」的网络成本：旧=2 次全新克隆×（本机网络最多 60s 死等+下载）；新=0 次（预览后 120s 内应用，物化命中检查阶段的克隆缓存）～1 次（缓存过期）。同仓库多技能批量检查共享一次克隆。
- 未做（用户明确排除）：codeload 改首选下载、代理相关。
- 遗留：60s 无活动超时仍是克隆预算（本次未动）；安全确认弹窗（ConfirmDialog 封装）无阶段文案。
