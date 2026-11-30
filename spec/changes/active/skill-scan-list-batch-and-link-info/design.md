# Design: skill-scan-list-batch-and-link-info

## 技术方案

### 新增模块

1. `apps/desktop/src/renderer/services/skill-path-display.ts`
   - `inferScannedSkillDisplayPath(localPath: string): string`：统一分隔符后保留最后 3 级路径，被截断时加 `.../` 前缀；不足 3 级返回原路径。迁移自 `SkillProjectsView` 内的 `inferDisplayPath`（2 级 → 3 级即本变更的边界修正）。

2. `apps/desktop/src/renderer/components/skill/SkillScanFilterBar.tsx`
   - 受控筛选条：`stats {total, managed, unmanaged, copy, symlink}` + `value` + `onChange` + `testIdPrefix`。
   - 迁移 `SkillAgentsView` 的 `getAgentSkillFilterButtonClass`（managed=emerald / unmanaged=amber / default 三种色调），文案复用现有 i18n key `skill.agentStats*`（AgentSkillAssetPanel 已复用同一组 key，命名虽带 agent 但已是跨面板通用文案）。
   - `SkillAgentsView` 与 `SkillProjectsView` 共用；testId 保持 `agent-skill-filter-*` / 新增 `project-skill-filter-*`。

3. `apps/desktop/src/renderer/components/skill/SkillScanBatchBar.tsx`
   - 受控批量操作条：`selectedCount` / `visibleCount` / `busy` / `actions: Array<{id,label,onClick,disabled?}>` / `onSelectAll` / `onClearSelection`。
   - 纯展示组件，业务动作由两个视图注入。

### 视图改造

- `SkillAgentsView`：
  - 卡片栅格 `grid-cols-[minmax(0,1fr)_12rem]` → `grid-cols-[auto_minmax(0,1fr)_12rem]`，行首为 `ui/Checkbox`（`data-testid="agent-skill-select"`）。
  - 筛选标签行替换为 `SkillScanFilterBar`（保持既有 5 个 data-testid 与 aria-pressed 行为）。
  - 新增 `selectedPaths: Set<string>`（按 `localPath`）；平台切换/扫描结果变化时剪除失效路径。
  - 批量动作：
    - `handleBatchImport`：过滤 `managedSkill === null` 的选中技能 → 沿用单技能导入的 instructions 水合逻辑 → 一次 `importScannedSkills(list, undefined, "copy")` → `scanSelectedPlatform()` + `loadDeployedStatus({force:true})` + toast。
    - `handleBatchUninstall`：确认弹窗 → 过滤 `!isPlatformBuiltin` → 逐个 `uninstallPlatformSkill(platformId, platformSkillPath)` → 统计成功/失败 → 刷新扫描与分发状态。
  - 软链卡片：`installMode === "symlink" && symlinkTargetPath` 时显示「软链指向：<target>」行（`data-testid="agent-skill-symlink-target"`）。
- `SkillProjectsView`：
  - 在 `visibleProjectSkills` 过滤链上加入 `projectSkillFilter`（与 Agent 相同五态）；统计基于 `getSkillScanStatus`（managed=isInMySkills；copy/symlink 仅统计非 external）。
  - 卡片同样三列栅格 + Checkbox（`data-testid="project-skill-select"`）。
  - 路径行改用 `inferScannedSkillDisplayPath`；软链行 `data-testid="project-skill-symlink-target"`。
  - 批量动作：`handleBatchImport`（同 Agent，copy 模式）；`handleBatchRemove`（确认弹窗 → 逐个 `deleteLocalFileByPath(localPath, ".")` → `handleScanProject(selectedProject)`）。

### 数据与契约

- 无 IPC/共享类型/DB 变更。`ScannedSkill.symlinkTargetPath`、`isAgentsHubManagedLink`、`installMode` 由 `getScannedSkillInstallMetadata` 填充，`scanLocalPreview`（项目）与 `scanPlatformSkills`（Agent）均已经返回。

### 兼容与回滚

- 纯 UI 行为增量，回滚即还原视图与两个新组件；无数据迁移。

## 权衡

- 批量导入选择「一次 importScannedSkills 调用」而非逐技能调用：结果对象自带 imported/skipped/failed 分类，天然支持部分失败统计；水合仍需逐技能读文件（仅 instructions 为空时）。
- 未抽公共扫描卡片组件：两视图卡片字段/动作差异较大（version、分发、卸载 vs 移除），强行抽象会扩大回归面；本变更只抽筛选条、批量条、路径 helper 三个低风险共享件。
- i18n 新 key 采用 `skill.scanBatch*` / `skill.symlinkTargetLabel` 平铺命名，与 `skill.project*` 系列一致。
