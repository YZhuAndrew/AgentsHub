# Proposal: skill-source-update-clone-reuse

## Why

更新 git 来源 Skill 时，点击「使用来源版本」（以及安全确认后的「确认更新」）会重新执行完整来源检查并再次克隆远端仓库。实测代码链路（v0.8.5）：

1. 渲染层 `updateInstalledSkillFromSource` 先重跑 `getInstalledSkillSourceUpdateStatus` → `getRemoteGitPackageSnapshot` → 全新临时克隆（#1），不复用打开更新预览弹窗时那次检查的任何结果。
2. 主进程物化（`skill:runPackageOperation` update 路径）→ `saveRemoteGitSkillPackage` → 又一次全新临时克隆（#2）+ 安全扫描 + 落盘。两次克隆的临时目录都用完即删，互不复用。

在本机网络（github.com git 协议被 DNS 污染挂起）下，每次克隆先触发 `GIT_CLONE_INACTIVITY_TIMEOUT_MS`（60s）无输出超时，才回退 codeload 压缩包下载。一次更新 = 2 次克隆 ×（最多 60s 死等 + 下载解压），用户看到按钮转圈 2–3 分钟以上。

## Scope

- ② 检查结果短 TTL 复用（渲染层）：点击应用后，若来源检查结果在 120s 内且本地技能未被修改，直接复用，不再重新发起远端检查。
- ③ 主进程 git 克隆缓存：同一 host/owner/repo/branch 在 5 分钟 TTL 内复用同一暂存克隆目录（检查克隆与物化克隆共享），最多 4 个仓库条目。
- ④ 更新进行中在按钮上显示实时阶段文案（克隆/下载归档/读取文件/安全扫描/写入），复用既有进度通道与 i18n 文案；重复检查未命中缓存时携带 requestId 使进度可见。

## Non-goals

- 不把 codeload 压缩包改为首选下载方式（用户明确不做 ①）。
- 不引入代理配置或修改 git 超时预算（60s/10min 不变）。
- 不改变安全扫描、`approvedPackageFingerprint` 审批、来源不可用降级等既有语义。

## Risks

- 检查结果 120s 内复用：本地技能在窗口期内被修改的窗口极小，且以 `skills.updated_at` 参与缓存校验，任何本地写入都会使缓存失效。
- 克隆缓存内目录复用：读取失败即整目录作废并回退一次全新克隆；TTL 过期后自动重新克隆；缓存位于 `getCacheDir()/skill-clone-cache`（一次性缓存区），不入 `data/` 权威树。
- 回滚：三处改动相互独立，均可单独回退（调用点恢复为原 mkdtemp + finally rm / 去掉缓存读取 / 移除 progressLabel 传参）。
