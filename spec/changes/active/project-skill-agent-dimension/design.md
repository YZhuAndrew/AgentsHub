# Design: project-skill-agent-dimension

## 数据与事实来源

- **分发状态（哪个库技能装在哪个 Agent）**：`window.api.skill.getMdInstallStatusBatch(skillIds)` 已返回 `Record<skillId, Record<platformId, boolean>>`。渲染层 store 的 `refreshDeployedStatus` 目前把它坍缩成 `deployedSkillNames: Set<string>`，本次在同一处额外保存完整明细 `deployedPlatformsBySkillId: Record<string, Record<string, boolean>>`。同一份数据、同一次刷新（30s TTL + 单飞复用不变），不新增主进程调用。
- **项目技能 ↔ 库技能匹配**：沿用 `buildSkillLibraryIdentityLookup` / `matchScannedSkillWithLookup`（path 归一化 + `directory_fingerprint`），项目视图已有 `importedSkill` 行模型，直接消费。
- **平台清单（筛选下拉与徽章解析）**：`getSupportedPlatforms()` + `filterEnabledPlatforms`（settings `disabledPlatformIds`）+ `sortSkillPlatformsByPreference`（settings `skillPlatformOrder`），与 `SkillQuickInstall` 的口径一致。徽章只显示能解析到已知平台的 `true` 项；未知平台 id 跳过。

## 模块落点

| 模块 | 职责 |
| --- | --- |
| `renderer/services/project-skill-agent-presence.ts`（新，纯函数） | `resolveDeployedPlatformIds(map, knownIds)`、`matchesProjectAgentFilter({isManaged, deployedPlatforms}, filter)`；筛选语义唯一事实来源 |
| `renderer/stores/skill/{skill-store-types,skill-library-slice,skill-library-actions}.ts` | 新增并维护 `deployedPlatformsBySkillId`（初始 `{}`；`refreshDeployedStatus` 与 `deployedSkillNames` 同批写入） |
| `renderer/components/skill/use-project-agent-distribution.ts`（新 hook） | 编排「未纳管 → 导入(copy) → 分发」：单技能确认导入、批量导入+收集、持有 QuickInstall / BatchDeploy 弹窗状态 |
| `renderer/components/skill/ProjectSkillAgentToggleRow.tsx`（新组件；替代初版只读徽章） | CC-Switch 风格图标开关行：全部启用平台、点亮/置灰、点击回调；置于卡片安装方式徽标行右侧（不嵌套进卡片主按钮，避免 button 嵌 button） |
| `renderer/components/skill/SkillProjectsView.tsx` | 接入筛选下拉（`projectAgentFilter`，随项目切换重置）、徽章、单发按钮（未纳管行）、批量「分发到 Agent」action、两个弹窗 |

依赖方向：UI → hook →（store / 纯服务 / 既有弹窗）；纯服务不依赖 React。无新增 IPC/preload/shared 契约。

## 交互与状态

- `projectAgentFilter: "all" | "undeployed" | <platformId>`，存于视图局部 state；与 `projectSkillFilter` 正交；切换项目时随既有 reset 块重置。
- 筛选语义：`all` 放行全部；`undeployed` = 未纳管 或（已纳管且无任何平台为 true）；具体平台 = 已纳管且 `map[platformId] === true`。
- 单技能分发：已纳管行走既有 Send → `SkillQuickInstall`；未纳管行新 Send 按钮 → 确认弹窗 → `importScannedSkills(copy)` → 用返回的 `importedSkills[0]` 打开 `SkillQuickInstall`；导入异常 toast 报错、不弹窗。
- 批量分发：拆分选中行为已纳管/未纳管；未纳管批量导入（copy，与既有批量导入一致的水合 instructions 前置）；全部失败则报错不开弹窗，部分失败 warning 提示后带成功部分 + 已纳管部分打开 `LazySkillBatchDeployDialog`。
- 图标开关直连分发/取消：已纳管行走 `togglePlatformDeploy`（copy/symlink 由 settings `skillInstallMethod` 决定；脏目标经 `useDeployDirtyOverwrite` 确认后 `overwriteDirtyTarget` 重试；symlink 回退 copy 时 warning 提示；成功后 `loadDeployedStatus({force})` + `bumpSkillPlatformStatusVersion`）；未纳管行点击先走导入确认，导入成功直接安装到所点平台。每 `skillId:platformId` 维度防重入（busy 图标转圈禁点）；分发弹窗链路（QuickInstall/BatchDeploy）的刷新仍由既有链路负责。

## 权衡

- **不为未纳管技能显示 Agent 痕迹**：按名字/fingerprint 去 39 个平台扫描结果里猜匹配需要先扫描全平台（历史上是「安装状态风暴」perf 事故的形状），且语义上是猜测。边界定为「Agent 维度 = AgentsHub 的分发记录」，未纳管技能经导入后自然进入可追踪状态。
- **store 保存明细而不是视图自查**：视图自查会绕过 TTL/单飞，重现状态风暴；明细与聚合同源写入，单一事实来源。
- **批量入口复用 `SkillBatchDeployDialog` 而不是在项目视图内重写平台多选**：该弹窗已覆盖 deploy/undeploy、模式选择、进度、失败明细。

## 兼容与回滚

- 纯渲染层 + store 增量字段：无 schema/IPC/preload 变化，回滚即还原相关文件。
- `deployedPlatformsBySkillId` 不持久化（内存态，随刷新重建），无迁移语义。

## 验证策略

- 纯函数单测：筛选语义全分支、平台解析边界（空 map、全 false、未知 id、顺序保持）。
- store 单测：`loadDeployedStatus` 后 `deployedPlatformsBySkillId` 与批量返回一致；失败路径保留旧值/清空语义与 `deployedSkillNames` 一致。
- 组件测试：徽章渲染（managed 有、unmanaged 无、溢出计数）、筛选下拉组合过滤、未纳管单发导入→弹窗、导入失败不开弹窗、批量分发导入收集与部分失败。
- i18n：7 locale 键齐备；既有回归套件全绿。
