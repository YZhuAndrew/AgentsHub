# Implementation: skill-scan-list-batch-and-link-info

## Shipped

- `services/skill-path-display.ts`：新增 `inferScannedSkillDisplayPath`（保留最后 3 级路径、统一反斜杠、不足 3 级返回原路径）。项目 Skill 卡片路径由此从 `.../skills/<name>` 修正为 `.../.agents/skills/<name>` / `.../.claude/skills/<name>` 等可辨识来源的形式。
- `components/skill/SkillScanFilterBar.tsx`：共享筛选标签条（全部/已纳管/未纳管/复制/软链 + 计数），样式与原 Agent 列表完全一致；`SkillAgentsView` 删除本地实现改为复用，`SkillProjectsView` 首次接入（testId 前缀 `project-skill-filter-*`）。计数口径与卡片徽标一致：未入库技能按外部口径不计入复制/软链计数。
- `components/skill/SkillScanBatchBar.tsx`：共享批量操作条（已选计数、全选当前可见、动作按钮、清除选择）。
- `SkillAgentsView`：卡片行首勾选框（`agent-skill-card` 内 `input[role=checkbox]`），支持单选/全选/清除；批量「导入我的 Skill」（仅未纳管选中项，一次 `importScannedSkills` 调用 + 逐技能水合 instructions，部分失败按 `{{succeeded}}/{{failed}}` 提示）；批量「从 Agent 卸载」（确认弹窗后逐个 `uninstallPlatformSkill`，内置技能自动排除且按钮禁用）；软链卡片新增「Links to / 软链指向：<目标路径>」行（`agent-skill-symlink-target`）。选择状态按 `localPath` 管理，平台切换清空、扫描结果变化时剪除失效路径。
- `SkillProjectsView`：同款勾选与批量条；批量「导入我的 Skill」（copy 模式，与单技能导入一致）与批量「从项目移除」（确认弹窗后逐个 `deleteLocalFileByPath`，完成后重扫项目，部分失败计数提示）；软链行 `project-skill-symlink-target`；路径改用共享 helper。项目切换/筛选重置时清空或剪除选择。
- 两视图卡片栅格从 `[minmax(0,1fr)_12rem]` 改为 `[auto_minmax(0,1fr)_12rem]`（行首勾选列）。
- 单技能导入的 instructions 水合逻辑在两视图内提取为 `hydrateScannedSkillInstructions`，供单/批量导入共用。
- i18n：7 语言新增 16 个 key（`skill.scanBatch*`、`skill.symlinkTargetLabel`），en/zh/zh-TW/ja/fr/de/es 全部补齐。
- 执行中的边界决策：批量导入与项目移除动作仅在存在合格选中项时可点；批量卸载确认框与单技能卸载确认框互不叠加；选择集合永远以最新扫描结果为准收敛，不产生悬挂选择。

## Verification

- `tests/unit/services/skill-path-display.test.ts`：9 用例（`.agents/.claude` 来源保留、3 级截断、短路径、Windows 反斜杠、尾部分隔符、空串）全部通过。
- `tests/unit/components/skill-agents-view-batch.test.tsx`：5 用例（软链指向仅软链卡显示、逐个勾选与批量条状态、全选/清除、批量导入仅未纳管并刷新扫描、批量卸载确认后逐路径卸载）全部通过。
- `tests/unit/components/skill-projects-view-batch.test.tsx`：6 用例（计数口径、五种筛选、隐藏目录路径显示、软链指向、批量导入未入库项、批量移除确认后删除并重扫）全部通过。
- 既有回归：`skill-agents-view.test.tsx`（15）、`skill-projects-view-overview/import/targets.test.tsx`（26）全部通过；两处栅格断言按新三列布局更新；targets 测试的目标文件夹按钮选择器收紧为完整路径正则（路径显示变化后旧短正则与卡片按钮重名）。
- 全量桌面 Vitest 套件：679 个测试文件 / 6042 个用例全部通过（0 失败，约 7.5 分钟）；`tsc --noEmit` 与 ESLint（全部改动/新增文件）零错误。

## Follow-ups

- `SkillProjectsView.tsx` 现为 1629 行（<2000 限制），后续若继续加功能建议按「列表/弹窗/批量动作」拆分。
