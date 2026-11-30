# Spec Delta: skill-update（已安装 Skill 来源更新）

## ADDED Requirements

### Requirement: 来源检查结果短 TTL 复用

点击「使用来源版本」或安全确认后的「确认更新」时，若该技能的最近一次来源检查结果满足以下全部条件，安装流程 MUST 复用该检查结果，不再发起远端解析（git clone / 压缩包下载）：

- 距检查完成不超过 120 秒；
- 该技能行的 `updated_at` 与检查时一致（本地未被修改）。

不满足任一条件时 MUST 重新执行完整来源检查，且该次检查携带本次操作的 `requestId` 使进度可见；检查结果成功返回后 MUST 写入缓存供后续复用。

#### Scenario: 预览后立即应用复用检查

- **WHEN** 用户在更新预览弹窗（由 120s 内的检查打开）点击「使用来源版本」
- **THEN** 不发起第二次远端解析，直接进入物化阶段

#### Scenario: 本地技能变更后缓存失效

- **WHEN** 检查完成后本地技能行被写入（`updated_at` 变化）再点击应用
- **THEN** 缓存不命中，重新执行来源检查

#### Scenario: 成功更新后缓存失效

- **WHEN** 一次来源更新成功完成（status=updated）
- **THEN** 该技能的缓存检查被清除，后续检查为全新检查

### Requirement: git 克隆暂存目录短 TTL 复用

主进程对 github.com / 自托管 Git 来源的包解析与物化（`getRemoteGitPackageSnapshot`、`getRemoteGitPackageFingerprint`、`saveRemoteGitSkillPackage`）MUST 在 5 分钟 TTL 内复用同一 `host/owner/repo/branch` 的克隆暂存目录：

- 最多同时缓存 4 个仓库目录，超出时淘汰最旧空闲条目；
- 复用前校验目录存在，读取失败时作废该条目并回退一次全新克隆；
- 克隆暂存目录位于 `getCacheDir()/skill-clone-cache`，进程启动后的首次使用 MUST 清扫 mtime 超过 2×TTL 的遗留目录；
- 克隆失败（含 codeload 回退失败）不写入缓存，行为与现状一致（抛出原始克隆错误）。

#### Scenario: 检查与物化共享一次克隆

- **WHEN** 同一仓库的来源检查克隆在 TTL 内，随后同一仓库的更新物化开始
- **THEN** 物化复用检查阶段的克隆目录，不重新 clone / 下载

#### Scenario: 同仓库兄弟技能批量检查只克隆一次

- **WHEN** 对同一仓库的多个技能在 TTL 内并发执行更新检查
- **THEN** 并发请求串行共享同一克隆目录，git clone / 压缩包下载只发生一次

### Requirement: 更新进行中的阶段文案

来源更新进行中时，更新预览弹窗的确认按钮 MUST 在转圈图标旁显示由进度事件驱动的本地化阶段文案（克隆仓库 / 下载仓库归档 / 读取包文件 / 安全扫描 / 写入更新，含已知克隆百分比），无进度事件时保持现状。

#### Scenario: 物化阶段显示克隆进度

- **WHEN** 更新物化触发全新克隆且进度事件携带 message=cloning-repository、clonePercent
- **THEN** 按钮文案显示「正在克隆仓库… N%」
