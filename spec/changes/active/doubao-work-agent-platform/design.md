# Design

## Platform Identity

- Platform id: `doubao`
- Display name: `豆包工作`（英文别名 Doubao Work；官方入口 doubao.com/work）
- Icon: bundled brand asset `assets/platforms/doubao.png`（复用既有 providers/doubao.png 官方 logo，带 alpha 通道）
- Platform family: `code-work`（默认归类，不属于 Claw 系）

## Local Asset Contract

| Asset | Contract | Evidence level |
| --- | --- | --- |
| Data root (darwin) | `~/Library/Application Support/Doubao/<Profile N>`（Chromium 多 profile 布局） | 用户实测确认（2026-09-04，本机 Default/Profile 2/Profile 5） |
| Root (darwin) | 默认 `~/Library/Application Support/Doubao/Profile 2`；主根缺失回退 `…/Doubao/Default` | 活跃 profile 由豆包 `Local State` 的 `profile.last_used` 记录（本机 = Profile 2） |
| Root (win32) | `%APPDATA%\Doubao\Profile 2` | AgentsHub inferred，跟随 Chromium user data 惯例 |
| Root (linux) | `~/.config/Doubao/Profile 2` | AgentsHub inferred |
| User skills | `.doubao/agent_mode/workspace/.user_skills/`（相对 profile 根） | 用户实测确认：标准 SKILL.md 包结构（SKILL.md + assets/references/scripts） |
| Built-in skills | 同 workspace 的 `.skills/`（豆包内置/官方技能，107+ 个） | 用户实测确认；豆包自管理，AgentsHub 不写 |
| MCP / rules / plugins / sessions | 未建模 | 无公开本地合同 |

`.user_skills` 与 `.skills` 的边界是硬边界：AgentsHub 只向 `.user_skills/` 分发用户技能，绝不写 `.skills/`。

`~/Doubao/`（含 `chats/` 与空 `skills/`）是豆包的另一处本地目录，与工作任务技能存储无关；初始建模曾误把它当技能根，已修正。

不声明 `rootEnvironmentVariable`、`mcpRelativePath`、`configFiles`、`globalRuleFile`：这些路径当前没有官方文档或本机证据，保持 skills-only 分发面（与 `trae-work`、`qoderwork`、`qwenwork` 同级建模）。

`launchPaths`（darwin）指向 `/Applications/Doubao.app`、`~/Applications/Doubao.app`，用于已安装检测（本机已确认该安装路径）。

### Profile 选择取舍

- 默认根硬编码 `Profile 2`：对本用户正确（活跃 profile 实测），其他用户若主根不存在会回退 `Default`，再不行可在 Agent 设置里改根目录（`builtinAgentOverrides.rootPath`）。不为 profile 探测引入动态逻辑。
- `Profile 5` 等编号 profile 不进 fallback 列表：编号因机器而异，静态列表只保留 Chromium 语义上必然存在的 `Default`。

## Affected Modules

1. `packages/shared/constants/platforms.ts` — `DEFAULT_SKILL_PLATFORM_ORDER` 追加 `doubao`；`SKILL_PLATFORMS` 追加平台条目。
2. `packages/shared/constants/agent-platform-capabilities.ts` — `AGENT_PLATFORM_DEPTH_CAPABILITIES` 登记 `doubao: depthCapabilities()`（providerModel/sessions/usage 均 planned，与同代 skills-only 平台一致）。
3. `apps/desktop/src/renderer/components/ui/PlatformIcon.tsx` — `doubao` 平台图标映射与 Lucide fallback。
4. `apps/desktop/src/renderer/assets/platforms/doubao.png` — 品牌资源（复制自 providers/doubao.png）。
5. 测试：`agent-platform-capabilities.test.ts`（平台总数 38→39、planned sessions 列表、inventory 覆盖）、`agent-root-paths.test.ts`（doubao 根目录与 skills 路径契约）。

## Tradeoffs

- 不做 MCP 目标：WorkBuddy 先例表明只有拿到官方 MCP 文件合同才建 target；豆包工作当前只有 skills 证据，避免发明不存在的配置路径。
- 不分 `doubao` / `doubao-work` 双 id：本机只有一个数据根布局，工作任务（豆包工作）与客户端共用该布局，单 id + 中文显示名即可表达。
- DEFAULT_SKILL_PLATFORM_ORDER 中 `doubao` 紧随 `workbuddy` 之后的国产办公 Agent 分组位置，不改变既有平台次序。
- 默认根硬编码 `Profile 2` 而非动态探测活跃 profile：注册表是静态契约，profile 探测涉及解析豆包 `Local State`（跨版本脆弱），先以「默认 + 回退 + 用户可改根」覆盖，动态探测留待官方文档化后再立项。

## Verification

- Focused: `agent-platform-capabilities.test.ts`、`agent-root-paths.test.ts`、`platform-icon.test.tsx`。
- Typecheck: desktop/shared/core。
- 文档 converge: `spec/knowledge/reference/agent-platforms.md`（Overview 表 + Inferred Inventory 表 + 建模建议）。
