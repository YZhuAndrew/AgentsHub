# 仓库瘦身：按实测使用面移除未用域（三刀）

## 目的

基于 2026-10-28 的功能实际使用面盘点（本机数据库行数、平台软链实测、CLI wrapper 命令面），移除确认零使用的域，把维护面收敛到实际使用的产品核心：技能中心、多平台分发、AI 索引、prompt 基础、rules、会话历史、本地备份恢复、CLI 三命令（skill list/install/project-install）。用户已确认：web/mobile/Cloudflare 无使用、无外部用户依赖、三刀全砍。

## 范围（三刀）

1. 第一刀：删除 apps/web、apps/web-cloudflare、apps/mobile，及其 CI workflow（web-cloudflare.yml、web-self-hosted.yml）、quality.yml 的 mobile job、surface 图中的 web/mobile 节点、根 package.json 相关脚本。约 47.7K 行。
2. 第二刀：删除插件域（全栈约 14.4K 行）、生图工作台（约 3.6K 行）、prompt 关系树与输出格式序列 UI（数据表保留不动）。
3. 第三刀：i18n 从 7 语言收敛为 zh+en，删除 de/es/fr/ja/zh-TW 及其加载与断言。

## 非目标

- 不改存储权威与 canonical 布局；不动 MCP 管理、技能工作流、WebDAV/S3（用户未列入本次三刀，另行拍板）。
- 不迁移或删除既有数据库表：generation_batches/generation_outputs、prompt_relations、prompt_output_format_items 保留为惰性空表，避免迁移风险。
- 不触碰在途未提交工作（19 个 active change 的脏文件）：插件 IPC 通道常量、usePluginChildSkillDeploy 钩子等接缝保留为惰性残留，待在途工作落地后清理。

## 风险与回退

- 公开仓库功能可见性变化：无外部用户（用户确认），AGPL 下历史版本仍可获取。
- 旧备份兼容：portable snapshot 中的插件载荷分支保留为导入容忍路径，不做破坏性收窄。
- 三刀各自独立提交，可单独 git revert。
