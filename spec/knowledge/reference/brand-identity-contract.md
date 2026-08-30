# 品牌身份契约 — AgentsHub 与 PromptHub 的边界

产品显示名是 **AgentsHub**。本项目是 [legeling/PromptHub](https://github.com/legeling/PromptHub)
（AGPL-3.0）的 fork，上游署名是有意保留的。本文档是权威边界：什么改成了
AgentsHub，什么**有意保留** "PromptHub"/"prompthub" 拼写。

出处记录：`spec/changes/archive/2026/08/2026-08-29-brand-agentshub-prompthub-replacement/`
（Wave 2 于 2026-08-29 收敛后归档）。

## 基本规则

- **用户可见的文案和显示面**一律用 **AgentsHub**：UI 文案、7 种语言的 i18n
  值、toast/对话框、窗口标题、应用/商店显示名、包描述、文档、官网、以及此后
  的发布说明。
- **已持久化的和对外契约类的标识**保留 **PromptHub/prompthub**：凡是已经写进
  用户磁盘、别的应用的配置文件、操作系统注册表、已发布产物、或在线服务契约
  的名字。盲目改名会让用户数据"消失"或破坏契约；只有配套完整迁移才允许改。

## 保留清单（禁止无迁移直接改名）

存储与目录布局：

- userData 目录 pin：`index.ts` 向运行时路径解析器传 `productName: "PromptHub"`，
  `runtime-paths.ts` 的 `DEFAULT_PRODUCT_NAME = "PromptHub"`——已安装用户的数据
  继续位于 `~/Library/Application Support/PromptHub` / `%APPDATA%/PromptHub`。
- 数据库文件名 `prompthub.db`（根目录与 `data/` 布局两处）及其备份检测正则。
- `runtime-storage-context.ts` 存储布局校验错误文案中的 "PromptHub storage ..."。
- `recovery-paths.ts` 的 `APP_NAME_VARIANTS = ["PromptHub", "prompthub"]`；
  `LEGACY_UPGRADE_BACKUP_ROOT_NAME = "PromptHub-upgrade-backups"`。
- `cli-installer.ts` 的 legacy wrapper 检测正则匹配 `PromptHub.app` 内容——必须
  继续识别旧版本安装期写入的 wrapper 脚本。
- 备份/导出产物：`.phub.gz`/`.phub` 扩展名、ZIP 内条目名
  `import-with-prompthub.json`、默认备份文件名前缀 `prompthub-backup-`、
  `prompthub-export*`、`prompthub.json`、`prompthubignore`、`prompthub.mdc`
  等持久化文件名。
- localStorage key（`prompthub-settings`、`prompthub-web-device-id`、
  `prompthub-web-auth*`）与持久化来源 ID（`prompthub-official`、
  `prompthub-cloud`）。
- 浏览器 IndexedDB 库名 `PromptHubDB`（Web 端持久化）。

契约与已发布产物：

- Homebrew cask `prompthub` 与 `prompthub` CLI 命令；tarball 名
  `prompthub-cli-*.tgz`（由 npm 包名 `@prompthub/cli` 派生，该包名保留），
  `.github/workflows/release.yml` 按此名查找产物。
- Electron bundle id `com.prompthub.app`（macOS TCC 授权与更新身份）、NSIS
  guid、自动更新 feed `owner: legeling / repo: PromptHub`（切换 feed 是发布
  流程决策，不属于品牌清扫）。
- HTTP 契约：`User-Agent: PromptHub-Updater`、`PromptHub/1.0`、
  `PromptHub/image-download`、`PromptHub/<provider>-connectivity`、
  `PromptHub/remote-skill-fetch`、`PromptHubDesktop/*`、web 路由响应头
  `X-PromptHub-Request-Id`、云服务请求头 `x-prompthub-client-*`。
- 外部 URL `https://api.prompthub.cloud`（线上服务域名）；GHCR 镜像
  `ghcr.io/legeling/prompthub-web`。
- `prompthub://` deep link scheme（桌面端协议注册 + 移动端 scheme）——操作
  系统级注册的协议标识。
- MCP managed-block 标记 `# >>> PromptHub MCP managed block >>>` /
  `<<< ... <<<`——已写进用户各种 MCP 配置文件，改了会变成孤儿块。
- 拖拽 MIME 类型 `application/x-prompthub-*`（跨界面契约）。
- 工具链环境变量 `PROMPTHUB_*` 与 window 全局 `__PROMPTHUB_*`（开发/测试
  工具标识）。
- 代码标识符：`PromptHubFile`、`PromptHubWebContext`、
  `PromptHubRuntimeCapabilities`、`parsePromptHubBackupFile*`、
  `isPromptHubManagedLink`、`isPromptHub*`、`solvePromptHubCaptcha*`、
  `promptHubCloud`，以及内建 skill "PromptHub CLI Operator" 的身份（slug、
  frontmatter name、tags、描述）——已安装的 skill 记录引用它。
- 上游引用：`legeling/PromptHub` 的 issue/PR 链接、fork 声明
  （"Fork of PromptHub..."）、`packages/db/LICENSE` 版权行——属于事实记录。
- 历史记录：`CHANGELOG.md` 与 `spec/issues/*/github-*.md` 快照（上游 issue
  标题必须原文保留）。

## 已改名（Wave 2，2026-08-29）

- 私有 npm scope `@prompthub/{desktop,web,web-cloudflare,mobile,core,db,shared}`
  → `@agentshub/*`（纯内部包；`@prompthub/cli` 因产物命名保留）。
- 应用、文档、官网、spec 记录、CI 文案、包元数据中所有用户可见的
  "PromptHub" 散文 → "AgentsHub"。
- 自描述仓库 URL → `github.com/YZhuAndrew/AgentsHub`（上游链接保持
  `legeling/PromptHub`）。

## 未来若要改保留清单项的迁移规则

禁止直接改名。必须先补配套迁移：key/文件名做双读双写；OS 注册与磁盘内容做
新旧名双识别；HTTP token 做服务端白名单兼容；已发布产物（cask、tarball、
feed）在同一发布窗口内协调改名。
