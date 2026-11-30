# Implementation

## Revision 2 (2026-09-04 用户实测修正)

用户指出豆包工作技能实际存储在 profile workspace 下，与本机核实一致：

- 技能真身：`~/Library/Application Support/Doubao/<Profile N>/.doubao/agent_mode/workspace/`
  - `.user_skills/`：用户自定义技能（本机已有 `tax-risk-check`、`guan-yun-ip-style`，标准 SKILL.md + assets/references/scripts 包结构）
  - `.skills/`：豆包内置/官方技能（107+ 个，豆包自管理，AgentsHub 不写）
- 活跃 profile：本机 `Local State` → `profile.last_used = "Profile 2"`（Default 名「工作」、Profile 2 名「YZhuAndrew」、Profile 5 的 `.user_skills` 为空）
- 初始建模的 `~/Doubao/skills/`（空目录）与工作任务技能无关，判为误判并修正

**注册表修正**（先红后绿）：rootDir 改为 `~/Library/Application Support/Doubao/Profile 2`（win32 `%APPDATA%\Doubao\Profile 2`、linux `~/.config/Doubao/Profile 2`，推断），`rootDirFallbacks` 回退 `Default`，`skillsRelativePath` 改为 `.doubao/agent_mode/workspace/.user_skills`。

**验证**：`agent-root-paths.test.ts` + `agent-platform-capabilities.test.ts` 38 tests passed；desktop typecheck 通过；已重新构建并覆盖安装本地测试包（见下）。

## Shipped

- `packages/shared/constants/platforms.ts`：`DEFAULT_SKILL_PLATFORM_ORDER` 追加 `doubao`（`workbuddy` 之后）；`SKILL_PLATFORMS` 追加 `doubao` 条目——显示名 `豆包工作`，根目录 `~/Doubao`（darwin/linux）/ `%USERPROFILE%\Doubao`（win32），`skillsRelativePath: "skills"`，darwin launchPaths 指向 Doubao.app。
- `packages/shared/constants/agent-platform-capabilities.ts`：`AGENT_PLATFORM_DEPTH_CAPABILITIES` 登记 `doubao: depthCapabilities()`（providerModel/sessions/usage planned，appearance unsupported）。
- `apps/desktop/src/renderer/components/ui/PlatformIcon.tsx`：`doubao` 图标映射（`assets/platforms/doubao.png`）+ Bot fallback。
- `apps/desktop/src/renderer/assets/platforms/doubao.png`：新增品牌资源（复制自 providers/doubao.png，官方 mark，带 alpha）。
- 测试：
  - `apps/desktop/tests/unit/services/agent-platform-capabilities.test.ts`：平台总数断言 38→39；`expectedPlannedSessionAdapters` 加入 `doubao`。
  - `apps/desktop/tests/unit/renderer/agent-root-paths.test.ts`：新增「Doubao Work skills-only 契约」用例（id/name/根目录/skills 相对路径、无 MCP/rules/config 资产、order 包含 `doubao`、asset preview 为空 MCP/agents/commands）。

## Evidence Recorded

- 本机 macOS 实测（2026-09-04）：`~/Doubao/` 存在，含 `chats/` 与空的 `skills/` 目录；`/Applications/Doubao.app` 已安装。
- 产品入口：`doubao.com/work`（豆包工作——豆包客户端的 AI 办公 Agent / 工作任务模式）。
- 社区报道（虎嗅 2026）：豆包工作会扫描本机预设 Agent Skill 目录并复制到自身目录——`~/Doubao/skills/` 即其本地技能根。
- 官方未文档化本地路径：win32/linux 根目录为 AgentsHub 推断，已在知识文档标注证据等级。

## Verification

- Red→Green：先改 `agent-platform-capabilities.test.ts` 与 `agent-root-paths.test.ts` 确认 3 处失败，实现后转绿。
- Focused: `agent-platform-capabilities` / `agent-root-paths` / `platform-icon` / `use-skill-platform` 共 62 tests passed。
- `packages/shared`：`node --experimental-strip-types --test tests/*.test.ts` 65/65 passed（含 `platforms.test.ts` order/registry 一致性动态校验）。
- `packages/core`：全量 59 files / 642 tests passed。
- Typecheck：desktop / shared / core `tsc --noEmit` 全部通过。
- desktop 全量单元套件：679 files / 6045 tests passed。
- `pnpm lint`（desktop）：通过。
- `pnpm spec:index` / `spec:index:check`：通过。

## Doc Sync

- `spec/knowledge/reference/agent-platforms.md`：Icon Provenance 表、AgentsHub-Inferred Inventory 表、Strong Candidates 表、建模建议各补 `doubao`（豆包工作）条目与证据等级。

## Follow-ups / Not Done

- MCP、Rules、Plugin、会话/记录 adapter：待官方公开本地合同后再立项（capability 保持 planned）。
- Windows/Linux 实测路径：待有对应环境时确认 `%USERPROFILE%\Doubao` 推断。
