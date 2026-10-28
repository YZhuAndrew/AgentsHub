# 任务清单

- T-001：删除 apps/web、apps/web-cloudflare、apps/mobile 目录（含未跟踪的 node_modules 残留）。
- T-002：根 package.json 移除 web/mobile 相关 15 个脚本；pnpm install 更新 lockfile。
- T-003：删除 web-cloudflare.yml、web-self-hosted.yml；quality.yml 移除 mobile job 与输出；surface-graph.mjs 与 detect-ci-surfaces.mjs 移除 web/mobile surface；同步 CI 配置测试。
- T-004：README/AGENTS/docs 分发渠道表述同步。
- T-005：归档 6 个被取代的 active change；pnpm spec:index。
- T-006：删除插件域自包含文件（组件目录/plugin.store/plugin.ipc/preload api/测试），清理干净接缝（ipc index、preload index、AgentPluginAssetPanel 及其引用）。
- T-007：删除生图域自包含文件与接缝（PromptViewContainers、AiTestModal、settings ai-workbench、ai services、cloud-api 中的生图引用）。
- T-008：删除关系树/输出格式 UI 文件与引用及测试。
- T-009：删除 de/es/fr/ja/zh-TW locale，i18n 加载器与语言断言收敛为 zh/en；AGENTS.md i18n 规则同步。
- T-010（后续，本变更外）：在途工作落地后清理惰性残留（插件 IPC 通道常量、pendingPluginChildDeploySkillIds、usePluginChildSkillDeploy、locale 残键）。

## 验证

- TEST-001：`pnpm --filter @agentshub/desktop typecheck` 通过（每刀后）。
- TEST-002：desktop 全量 `pnpm test:run` 通过（三刀完成后）。
- TEST-003：`pnpm lint`（file-size + desktop lint）通过。
- TEST-004：`pnpm spec:index:check`、`pnpm spec:traceability` 通过。
