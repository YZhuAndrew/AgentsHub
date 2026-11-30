# Design: skill-source-update-clone-reuse

## 现状链路（改动点标注）

```
点击「使用来源版本」
  └─ useSkillSourceUpdate.applySourceReview()                 (requestId A, beginRequest)
       └─ store.updateInstalledSkillFromSource(skillId, opts)
            ├─ getInstalledSkillSourceUpdateStatus(skillId)    ← [改动②] 未传 requestId；命中缓存则整段跳过
            │    └─ resolveRegistrySkillRemoteState
            │         └─ IPC skill:getRemoteGitPackageSnapshot
            │              └─ withRemoteGitSkillPackage        ← [改动③] mkdtemp 全新克隆 → 缓存复用
            └─ applyCheckedRegistryUpdate
                 └─ materializeRegistryUpdate
                      └─ IPC skill:runPackageOperation (requestId A)
                           └─ saveRemoteGitSkillPackage       ← [改动③] mkdtemp 全新克隆 → 缓存复用
```

## D1 检查结果缓存（渲染层）

- 位置：`apps/desktop/src/renderer/stores/skill/skill-registry-actions.ts` 模块级 `Map<skillId, {check, localUpdatedAt, cachedAt}>`。
- 写入：`getInstalledSkillSourceUpdateCheck` 成功返回非空 check 时写入。
- 读取：`updateInstalledSkillFromSource` 开头；命中条件 = 未过 TTL（120s，导出常量 `INSTALLED_SOURCE_CHECK_REUSE_TTL_MS`）且 `skills` 中该行 `updated_at` 与缓存一致（任何本地写入都会刷新 `updated_at`，天然失效）。
- 失效：TTL 过 / `updated_at` 不匹配 / 更新成功（status=updated）后显式删除。
- 未命中回退：`getInstalledSkillSourceUpdateStatus(skillId, { requestId })` —— 顺带修复未命中重查不带 requestId 导致进度事件被丢弃的问题。
- 测试钩子：导出 `resetInstalledSourceCheckCacheForTests()`、`getInstalledSourceCheckCacheSizeForTests()`。

## D2 git 克隆缓存（主进程）

- 新文件：`apps/desktop/src/main/services/skill-git-clone-cache.ts`。
- 根目录：`path.join(getCacheDir(), "skill-clone-cache")`（一次性缓存区，不在 data/ 权威树、不进 skill-containers 清单）。
- key：`${host.toLowerCase()}/${owner.toLowerCase()}/${repo.toLowerCase()}#${branch?.trim()||"HEAD"}`。
- API：`withCachedSkillRepoClone(input, read, deps?)`，`input` 即 `CodeloadFallbackParams` 所需字段；`deps` 可注入 `clone`（默认 `cloneGitRepoWithCodeloadFallback`）、`now`、`ttlMs`，供测试。
- 语义：
  - per-key 串行（busy promise 链），并发同 key 等待后直接复用；
  - 命中 = 未过 TTL 且目录存在（含 `.git`）；`read` 抛错 → 删除该条目与目录 → 全新克隆一次重试（重试仍失败则抛原始错误）；
  - 未命中 → mkdtemp 到缓存根（前缀 owner-repo-）→ 克隆（含 codeload 回退）→ 成功才入缓存；失败清理目录并抛原始错误；
  - 条目上限 4，超出淘汰最旧空闲；每条目空闲 TTL 后 setTimeout 自毁（rm + delete）；
  - 进程内首次使用前执行一次 stale sweep：清理缓存根下 mtime > 2×TTL 的遗留目录（进程崩溃/强退自愈）。
- 接线：`withRemoteGitSkillPackage` 与 `saveRemoteGitSkillPackage` 的 mkdtemp/clone/finally-rm 块替换为 `withCachedSkillRepoClone`，原 `resolveSnapshotSkillDirectory`/`validateMaterializedSkillPackage`/读取与安全扫描/落盘逻辑保持在回调内不变。`getRemoteGitSkillPackageFingerprint`（经 withRemoteGitSkillPackage）自动获益。
- 导出 `clearSkillCloneCache()` 供测试与后续「清理缓存」入口。

## D3 阶段文案（渲染层 UI）

- `SkillStoreUpdateReviewDialog` 新增可选 prop `progressLabel?: string | null`；isLoading 时在转圈图标旁渲染（`max-w` 截断 + title 提示），无值保持现状。
- `SkillFullDetailPage` 来源预览弹窗传 `progressLabel={sourceUpdate.progress ? formatSourceUpdateProgressLabel(sourceUpdate.progress, t) : null}`；安全确认弹窗是通用 `ConfirmDialog` 封装，本次不改（其确认路径的耗时已由 ②③ 消除）。
- 文案映射与 i18n key（`skill.progressCloning` 等 7 locale 齐备）全部复用 `useSourceUpdateProgress` 既有实现，不新增 key。

## 验证

- 单测（先写）：`skill-git-clone-cache.test.ts`（复用/TTL/串行/失效回退/淘汰/stale sweep/key 归一）；`skill-store-source-check-reuse.test.ts`（复用/updated_at 失效/TTL 失效/成功后失效/未命中传 requestId）；对话框 progressLabel 渲染用例。
- 既有回归：`skill-git-codeload-fallback.test.ts`、`skill-store-source-update-failures.test.ts`、i18n 完整性、lint（file-size 门）。
- 覆盖率：新增分支 100%（行/分支/条件）。
