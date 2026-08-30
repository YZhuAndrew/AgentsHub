# Tasks

## Wave 1 — user-visible brand swap（2026-08 完成）

- [x] `T-BRAND-001` 定义变更边界（proposal.md）；记录 keep/don't-keep 品牌契约
- [x] `T-BRAND-002` 7 个 locale JSON value 批量替换 `PromptHub`→`AgentsHub`（保留小写 `prompthub` cask/CLI 文本）
- [x] `T-BRAND-003` renderer 组件硬编码字符串替换（TitleBar/SettingsModal/Toast/RendererErrorBoundary 等）
- [x] `T-BRAND-004` renderer settings / skill / agent / mcp / plugin / rules 面板硬编码 fallback 与文案替换
- [x] `T-BRAND-005` main 进程用户可见消息替换（updater.ts / legacy-cli-invocation.ts）+ package.json description
- [x] `T-BRAND-006` 服务文件错误文案替换，保留函数名（database-backup*.ts / self-hosted-sync.ts / cloud-api.ts / skill-package-operation.ts）
- [x] `T-BRAND-007` AI 系统提示文本替换（ai-content-workflows.ts / quick-add-utils.ts / image-prompt-reverse-utils.ts）
- [x] `T-BRAND-008` 验证：hardcode-regression 测试、i18n parity/相关组件测试、`pnpm lint`；`grep` 复核剩余 `PromptHub`（应只剩内部契约/保留项）
- [x] `T-BRAND-009` 更新 implementation.md：记录实际改动、保留的内部契约清单与原因

## Wave 2 — npm scope 改名 + 全库清扫（2026-08-29）

- [x] `T-BRAND-010` 记录 Wave 2 边界：`@prompthub/*` 私有包 scope 改名（`@prompthub/cli` 因发布产物 `prompthub-cli-*.tgz` / Homebrew cask 契约保留）；大写 `PromptHub` 散文全库清扫；小写 `prompthub` 持久化标识一律保留
- [x] `T-BRAND-011` scope 改名落地：7 个私有包 package.json、全部 import、根 scripts `--filter`、CI workflows、配置与测试；`pnpm-lock.yaml` 重新生成
- [x] `T-BRAND-012` 全库文档清扫：docs/、website/、spec/（active/archive 变更记录）、AGENTS.md、README 多语言、CONTRIBUTING、`.github/`、package.json 描述字段、mobile 显示名（`AgentsHub Mobile`）
- [x] `T-BRAND-013` 保留项治理：跳过文件清单 + 保护 token 清单（见 implementation.md Wave 2）；跳过文件中的 scope import 单独补改
- [x] `T-BRAND-014` 修复清扫回归：`runtime-storage-context.test.ts` 断言回滚（源码保留存储域文案）；`apps/web/src/routes/ai.ts` 响应头 `X-PromptHub-Request-Id` 回退（服务端 HTTP 头契约）；`cli-installer.ts` legacy wrapper 检测正则回退（须继续识别旧版 `PromptHub.app` wrapper 内容）；`upgrade-backup-startup` 降级错误文案确认改名并同步测试断言
- [x] `T-BRAND-015` 修复既有品牌 URL 回归：`packages/shared/constants/mcp-market.ts` 中 `github.com/legeling/AgentsHub`（Wave 1 误改产物，目标仓库不存在）→ `github.com/YZhuAndrew/AgentsHub`；各 package.json `repository` 自描述字段 → `YZhuAndrew/AgentsHub`
- [x] `T-BRAND-016` 验证：全包 typecheck、core/shared/cli/desktop/web 测试、`pnpm lint`、残留 grep 审计（大写/小写均限定于保留清单）
- [x] `T-BRAND-017` 收敛：品牌身份契约沉淀至 `spec/knowledge/reference/brand-identity-contract.md`，变更归档
