# 实施记录

## 已落地（2026-10-28）

三刀全部执行完毕，desktop typecheck 0 错误、eslint 0 错误。

### 第一刀：分发渠道（约 47.7K 行）

- 删除 apps/web、apps/web-cloudflare、apps/mobile 及未跟踪 node_modules 残留。
- 根 package.json 移除 15 个 web/mobile 脚本；pnpm install 后依赖减少 67 个，lockfile 更新。
- 删除 web-cloudflare.yml、web-self-hosted.yml；quality.yml 移除 mobile 输出与 mobile-verify job。
- surface-graph.mjs / detect-ci-surfaces.mjs / select.mts（REQUIRED_LAYERS）/ checks.mts（验证注册表）移除 web-self-hosted、web-cloudflare、mobile 三个 surface 及其检查块（33 项检查保留）。
- 同步 4 个 CI 配置测试与 README、docs/README.md、AGENTS.md 的分发渠道表述；删除 docs/web-self-hosted.md、docs/cloudflare-workers.md。
- 归档 6 个被取代的 active change（image-generation、plugin×2、web×2、mobile）并重建 spec index。

### 第二刀：插件 / 生图 / 关系与输出格式（约 20K 行）

- 插件域：组件目录（37 组件）、plugin.store、plugin.ipc、preload api、AgentPluginAssetPanel、SidebarPluginPanel、AgentDeepSeekHarnessPanel、agent-workspace 插件页签与 rail 项、TopBar 插件搜索/新建、备份的插件收集与恢复调用点、renderer-persistence 插件域、约 25 个测试文件。
- 生图工作台：8 个 ImageGeneration* 组件、generation.ipc、generation-library、preload api、generation-workbench-runner、视图模式"generation"、侧栏与顶栏入口。保留 services/ai.ts 的 generateImage 薄层与 AI 测试弹窗生图路径（供应商调用管道，不属工作台功能面）。
- 关系与输出格式：PromptRelationshipPanel、PromptOutputFormatPanel、prompt-relation-suggestions、prompt-description-relation-sync、PromptGraphView 与 graph 视图模式、描述 @-mention 候选、详情弹窗关系按钮、元数据面板两个子面板、store 描述关系调和。
- 数据库表保留为空表：generation_batches/outputs、prompt_relations、prompt_output_format_items、prompts.parent_id。promptions IPC 中 relations/outputFormat 持久化集成保留（写空数组，无害）。

### 第三刀：i18n 7→2（约 24K 行 JSON）

- 删除 de/es/fr/ja/zh-TW locale 与 agent-definitions、agent-deepseek-harness 两个消息表的非中英块；i18n 加载器、语言归一化（normalizers/language-setting/tray-menu/i18n index）收敛为 zh/en，zh-TW 等一律映射 zh。
- 语言选择器只列简体中文/English；托盘菜单语言块裁剪；self-hosted-sync 语言白名单收敛；AGENTS.md i18n 规则改为双语言。
- 测试助手 tests/helpers/i18n.tsx 只装 en/zh。

## 惰性残留（T-010，待在途工作落地后清理）

在途脏文件未触碰导致的残留：packages/shared/types/settings.ts 的 Language 类型与 SUPPORTED_LANGUAGES 仍含 7 值；packages/shared/constants/ipc-channels.ts 仍含插件通道；skill.store 的 pendingPluginChildDeploySkillIds 与 usePluginChildSkillDeploy.ts（生产者已删，钩子空转）；zh/en 中删除域的 i18n 残键；settings ai-workbench 的 imageGeneration 路由项；数据库空表。备份范围 UI 中 plugins 选项保留（收集恒为空）。

## 验证状态

- `pnpm --filter @agentshub/desktop typecheck`：0 错误。
- desktop eslint：0 错误。
- node --test CI 配置测试（detect-ci-surfaces/version-alignment/react-type-boundaries/registry-selection）：全绿。
- desktop 全量 vitest：见下方回填。
- lint:file-size：3 个超线文件均为用户在途工作（SkillFullDetailPage/SkillProjectsView/skill-file-editor.test），与本变更无关。
