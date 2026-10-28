# 设计：三刀移除的边界与接缝策略

## DES-001 分发渠道移除的耦合面

apps/web、apps/web-cloudflare、apps/mobile 无 packages→apps 反向依赖，可整目录删除。耦合面在：根 package.json 脚本（verify:web/build:web/dev:mobile 等 15 项）、.github/workflows 两个 workflow、quality.yml 的 mobile job、scripts/verification/surface-graph.mjs 的 surface 定义（web-self-hosted/web-cloudflare/mobile 三节点及其路径规则）、scripts/detect-ci-surfaces.mjs 的 mobile 输出、对应 CI 配置测试。release.yml 不含 web 构建（Cloudflare 引用仅 R2 安装包镜像，保留）。

## DES-002 域移除的接缝策略

插件域、生图域、关系/输出格式 UI 的自包含文件整删（组件目录、store、ipc handler、preload api、renderer service、对应测试）。接缝处理原则：

- 干净接缝文件（main/ipc/index.ts、preload/index.ts、AgentPluginAssetPanel 等）：同步移除引用。
- 在途脏文件（packages/shared/constants/ipc-channels.ts、skill.store 的 pendingPluginChildDeploySkillIds、usePluginChildSkillDeploy.ts、SkillManager.tsx）：不改。残留为惰性代码：插件通道常量无 handler；待部署列表永远为空，钩子 effect 空转。记为后续清理任务 T-010。
- portable snapshot 的插件载荷导入分支保留：保证旧备份兼容（DES 依据 AC-003）。
- 数据库表不删：generation_batches/generation_outputs、prompt_relations、prompt_output_format_items 转为无人写入的空表，避免迁移。prompts.parent_id 列保留（树形列表可能共用）。

## DES-003 i18n 收敛

删除 5 个 locale JSON 与 i18n/index.ts 中的资源注册；语言设置项与 locale 一致性测试改为仅断言 zh/en。zh/en 中删除域的残键保留（无害，避免大面积键清理风险）。

## DES-004 治理同步

被移除域对应的 active change（desktop-image-generation-workbench、plugin-management、plugin-issue-190-multi-native-manifests、web-agent-service-parity、web-sync-contract-completion、mobile-prompt-persistence-hardening）随刀归档，附"被本变更取代"说明。spec:index 重建索引。
