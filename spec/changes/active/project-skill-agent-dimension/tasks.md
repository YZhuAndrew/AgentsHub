# Tasks: project-skill-agent-dimension

- [x] T1 测试先行：`tests/unit/services/project-skill-agent-presence.test.ts`（筛选语义全分支 + 平台解析边界）
- [x] T2 测试先行：store 测试 `deployedPlatformsBySkillId`（成功写入明细 / 失败路径与既有聚合一致）
- [x] T3 `services/project-skill-agent-presence.ts` 纯函数落地并使 T1 通过
- [x] T4 store 三处落地（types / slice 初始值 / `refreshDeployedStatus` 同批写入）并使 T2 通过
- [x] T5 `use-project-agent-distribution.ts` 编排 hook（单发确认导入→QuickInstall；批量导入收集→BatchDeployDialog；部分/全部失败口径）
- [x] T6 `SkillProjectsView` 接入：Agent 徽章（新 `ProjectSkillAgentBadges`）、筛选下拉、未纳管单发按钮、批量 action、弹窗接线；`skill-projects-view-agent-dimension.test.tsx` 覆盖 spec 场景
- [x] T7 i18n 7 locale 补齐新增 `skill.*` 键
- [x] T8 相关测试全绿 + tsc + ESLint；全量回归结果记入 implementation.md
- [x] T9 （2026-09-05 用户反馈改版）CC-Switch 风格图标开关行替代只读徽章：togglePlatformDeploy（含脏目标守卫/回退提示/防重入）、未纳管带目标平台导入流、组件测试 11 用例、i18n 换血（删 projectDeployedAgentsLabel、增 projectAgentDeployTo/UndeployFrom/InstallFallback/ToggleFailed ×7）
