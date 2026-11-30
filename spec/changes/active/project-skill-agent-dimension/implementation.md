# Implementation: project-skill-agent-dimension

## Status

- 2026-09-05: 全部任务落地（未提交，留在工作区与其他在途改动并列）；验证门全绿。

## What Shipped

- `services/project-skill-agent-presence.ts`（新）：`resolveDeployedPlatformIds`（仅保留已知平台中状态严格为 `true` 的项、按平台清单顺序输出）与 `matchesProjectAgentFilter`（all / undeployed / 具体 platformId 三种语义，未纳管行只可能命中 all 与 undeployed）。
- store：`SkillState` 新增 `deployedPlatformsBySkillId: Record<string, Record<string, boolean>>`（内存态，不持久化）；`refreshDeployedStatus` 在同一次 `getMdInstallStatusBatch` 刷新中与 `deployedSkillNames` 同批写入，失败时两者一起清空；slice 初始 `{}`；types / slice / actions 三处键清单同步。
- `services/hydrate-scanned-skill.ts`（新）：把项目/Agent 视图重复的「导入前水合 instructions」抽成共享 helper（本变更内新 hook 使用；两视图既有副本未动，作为后续收敛项）。
- `components/skill/use-project-agent-distribution.ts`（新）：Agent 维度编排 hook——平台清单加载（`getSupportedPlatforms` + `filterEnabledPlatforms` + 用户排序，与 SkillQuickInstall 同口径，加载失败降级为空清单并记日志）；单发分发（已纳管直接开 `SkillQuickInstall`，未纳管先经 ConfirmDialog 说明，确认后 copy 导入并以返回的 `importedSkills[0]` 打开弹窗，失败报错不弹窗）；批量分发（未纳管批量 copy 导入，全部失败报错不开弹窗，部分失败 warning 后把成功导入 + 已纳管一起交给 `SkillBatchDeployDialog`）。
- `components/skill/ProjectSkillAgentBadges.tsx`（新）：已分发 Agent 图标 chips，最多 3 个 + `+N` 溢出。
- `SkillProjectsView`：接入上述模块——卡片徽章（仅已纳管行）、Agent 筛选下拉（`data-testid=project-skill-agent-filter`，与状态 pill 正交、随切换项目重置）、未纳管行「分发到 Agent」按钮（`project-skill-distribute`）、批量操作条新增「分发到 Agent」（`skill-scan-batch-distribute`）、导入确认 ConfirmDialog 与懒加载 `SkillBatchDeployDialog`（Suspense 包裹）。
- i18n：新增 11 键 × 7 locale（`skill.projectAgentFilter*`、`skill.projectDeployedAgentsLabel`、`skill.projectDistribute*`、`skill.scanBatchDistributeToAgents`、`skill.projectBatchDistribute*`），JSON 均通过解析校验。

## Decisions During Execution

- 需求原文「项目 Skill 按 Agent 管理（分类筛选、分发、管理等）」存在两种落地解读，向用户提问未获回复；按推荐项执行「补齐项目→Agent 维度」（部署状态展示 + 按 Agent 筛选 + 直接分发）。「AI 大类/小类筛选进项目列表」为备选解读，未包含在本变更内，待用户确认后可另起或追加任务。
- Agent 维度边界定为「AgentsHub 的分发记录」（库技能 × 平台安装状态）：不为未纳管技能对 39 个平台扫描结果做名字级猜测匹配，避免重现安装状态风暴的形状；未纳管技能经导入后自然进入可追踪状态。

## Verification

- `tests/unit/services/project-skill-agent-presence.test.ts`：12 用例（解析边界：空/全 false/未知 id/顺序/非布尔；筛选语义全分支）。先写后实现，曾红后绿。
- `tests/unit/stores/skill-store-deployed-platforms.test.ts`：3 用例（明细写入、空库不发批量请求、失败时明细与聚合一并清空）。
- `tests/unit/components/skill-projects-view-agent-dimension.test.tsx`：8 用例（徽章仅已纳管行、>3 平台溢出 +2、筛选 all/undeployed/平台、未纳管确认后导入→弹窗且 loadDeployedStatus(force) 刷新、导入失败不开弹窗、批量混合选择导入收集、部分失败 warning + 跳过、全部失败不开弹窗）。
- 相关回归：skill-projects-view / skill-agents-view / skill-store 系列等 27 文件 221 用例全绿。
- 全量桌面套件：685 文件 / 6132 用例全部通过（`pnpm test -- --run`）。
- `pnpm typecheck`（tsc --noEmit）零错误；`eslint` 对全部触碰文件 `--max-warnings 0` 通过。`tsconfig.test.json` 直查存在多处既有遗留测试类型错误，与本次改动无关（`pnpm typecheck` 主门不覆盖该配置）。
- 文件大小：`SkillProjectsView.tsx` 1814 行（< 2000 上限），新增文件均 < 230 行。

## Follow-ups

- AI 大类/小类筛选是否也进项目/Agent 列表：待用户拍板（proposal Non-goals 已记录）。
- 项目/Agent 两个视图既有 `hydrateScannedSkillInstructions` 副本可切换到共享 helper。
- `SkillScanBatchBar` 的「分发到 Agent」与「导入我的技能」同为 primary 样式，视觉主次可再打磨。

## Round 2 (2026-09-05): CC-Switch 风格图标开关（用户反馈改版）

用户要求：卡片「外部安装」同一行右侧展示全部 Agent 图标，已分发点亮、未分发置灰，点击直接分发/取消（不再只读）。

- `ProjectSkillAgentBadges`（只读徽章）删除，替换为 `ProjectSkillAgentToggleRow`：渲染全部启用平台图标（`aria-pressed` 区分点亮/置灰，busy 转圈禁点），置于安装方式徽标行右侧。改版中发现并修复 button 嵌 button 的非法 DOM：卡片中列重构为「内容按钮 + 徽标/开关行」两段，开关行移出主按钮。
- `use-project-agent-distribution` 新增 `togglePlatformDeploy`：copy/symlink 由 settings `skillInstallMethod` 决定；`extractDeployDirtyTarget` 命中时经 `useDeployDirtyOverwrite` 确认后带 `overwriteDirtyTarget` 重试；symlink 回退 copy 时 warning 提示；成功后 `loadDeployedStatus({force})` + `bumpSkillPlatformStatusVersion`；`skillId:platformId` 防重入。未纳管行点击置灰图标 → 既有导入确认 → 导入成功直接安装到所点平台（不再打开平台选择弹窗）。
- `use-skill-platform` 的 `isCopyFallback` 改为导出供复用。
- i18n：删除 `skill.projectDeployedAgentsLabel`，新增 `skill.projectAgentDeployTo` / `projectAgentUndeployFrom` / `projectAgentInstallFallback` / `projectAgentToggleFailed` × 7 locale。
- 测试：组件测试改写为 11 用例（点亮/置灰渲染、直连卸载、直连分发、脏目标确认重试、未纳管点击导入+定点安装、原有筛选/弹窗/批量用例保留）；含 `installWindowMocks` 会整体替换 window.api 的坑（新增 `mockWindowSkillApi` 全量 skill 面助手）。相关回归 9 文件 78 用例全绿，tsc 零错误，触碰文件 ESLint 零警告。
- 修复后重新打包并覆盖安装本机（`pnpm electron:build` → 退出旧进程 → ditto 到 /Applications → 启动）。
