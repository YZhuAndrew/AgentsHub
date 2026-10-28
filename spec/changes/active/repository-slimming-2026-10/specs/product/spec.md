# 产品规格变更：移除未用分发渠道与域

## 移除的需求

- FR-001（移除）：自部署 web 版（apps/web）与 Cloudflare Worker 后端（apps/web-cloudflare）作为分发渠道不再提供。
- FR-002（移除）：移动端应用（apps/mobile）不再提供。
- FR-003（移除）：插件管理域（我的插件/插件商店/Agent 插件分发/插件子技能导入入口）不再提供。
- FR-004（移除）：生图工作台（生成批次、失败记录、图片生成历史）不再提供。
- FR-005（移除）：prompt 关系树与自定义输出格式序列 UI 不再提供。
- FR-006（修改）：界面语言收敛为中文与英文；de/es/fr/ja/zh-TW 不再内置。

## 保持的需求

- FR-101：技能库、导入（git/codeload/skills.sh）、市场、批量操作、AI 分类索引、my-repos 同步、更新检查——行为不变。
- FR-102：平台分发至 ZCode、Claude Code、Codex、Cherry Studio（copy）、Doubao 及其余已接入平台——行为不变。
- FR-103：prompt 列表/编辑/搜索（FTS）/版本/文件夹/标签——行为不变。
- FR-104：AI 模型设置与 skillAnalysis 路由——行为不变。
- FR-105：rules 管理、Agent 会话历史、本地备份恢复、升级安全点——行为不变。
- FR-106：CLI 的 skill list/install/project-install 命令面——行为不变。

## 验收标准

- AC-001：三刀后 `pnpm --filter @agentshub/desktop typecheck`、desktop 全量测试、`pnpm lint` 通过。
- AC-002：桌面应用启动、技能库与分发流程不回归（用户日常使用面）。
- AC-003：本地备份/恢复不回归；旧备份导入不因插件载荷存在而失败。
- AC-004：删除域的 i18n 残键不触发回归断言；语言切换仅列 zh/en。
