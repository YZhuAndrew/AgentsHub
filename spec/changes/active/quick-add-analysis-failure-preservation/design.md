# Design

## 技术方案

移植上游 `97e2b51d` 的语义，保留本地单组件结构（不引入上游 wrapper/`QuickAddDialog` 拆分）。

### quick-add-utils.ts

1. `getQuickAddFallbackTitle`：首行选择条件由 `.find(Boolean)` 改为「非空且非整行模板标记」，新增私有 `isTemplateMarker`（`/^\[[^\[\]\n]+\]$/`，要求整行只有标记，`[Review] Summarize` 这类前缀不受影响）。
2. `QuickAddAnalysisResult.title: string`（必填）；`parseQuickAddAnalysisResult` 在 `parsed` 缺失、`title` 缺失/空白/模板标记时返回 null——调用方据此把「无可用标题」归入分析失败，不再落盘。

### QuickAddModal.tsx

1. `handleCreate` 拆为「守卫壳 + `createPrompt` 主体」：壳里用 `submittingRef`（ref 而非 state，避免闭包读到过期值）防重入；`finally` 中按会话有效性恢复 `isSubmitting`。
2. 分析模式创建记录时直接传 `getQuickAddFallbackTitle(promptText, t("prompt.newPrompt"))`，删除占位标题路径。
3. 分析阶段独立捕获：解析失败（含 null）→ throw → `quickAdd.savedAnalysisFailed` toast，保持已存记录不动；写回失败 → `quickAdd.analysisSaveFailed` toast。两条路径都不再执行回退标题改写（落盘标题已是回退标题，无需改写）。
4. `onCreate` 返回 null → `quickAdd.createFailed` toast、保留输入；壳捕获创建抛错同样报告。`onClose()` 与 `setIsSubmitting(false)` 均按 `canApplyAsyncResult(session)` 守卫，迟到完成不关闭重开的新会话。
5. `onCreate` prop 类型收紧为 `Promise<Pick<Prompt, "id"> | null | undefined>`。

### i18n（zh/en）

新增 3 键（文案取自上游 en/zh 原文）：
- `quickAdd.createFailed`
- `quickAdd.savedAnalysisFailed`（{{title}} 插值）
- `quickAdd.analysisSaveFailed`（{{title}} 插值）

### 测试基建（集成测试）

新文件 `tests/integration/quick-add-analysis-persistence.test.tsx`（jsdom）：
- `vi.mock("electron")` 提供 ipcMain/ipcRenderer 进程内管道：`handle` 收集 handler，`invoke` 按 `IPC_CHANNELS` 路由（首参 event 传 `undefined`，与本地 handler `(_, id, data)` 签名一致）。
- `configureRuntimePaths({ userDataPath: tmpRoot })` + `@agentshub/db` 的 `initDatabase(path.join(tmpRoot, "data", "prompthub.db"))` 建真实文件库；`PromptDB`/`FolderDB` 来自 `@agentshub/core`；`registerPromptIPC` 走生产注册代码。
- `installWindowMocks({ api: { prompt: promptApi } })` 挂真实 preload API，渲染层→store→preload→IPC→SQLite 全链路为生产代码；仅 `chatCompletion`（AI 响应）与 Electron 传输被替换。
- 持久性验证：`cleanup()` 后 `closeDatabase()` + 同路径 `initDatabase` 重开 + 重新注册，`promptApi.getAll()` 与重开前一致。

## 受影响模块

| 模块 | 变化 |
|---|---|
| `apps/desktop/src/renderer/components/prompt/quick-add-utils.ts` | 解析收紧 + 模板标记 |
| `apps/desktop/src/renderer/components/prompt/QuickAddModal.tsx` | 落盘时机/守卫/错误报告 |
| `apps/desktop/src/renderer/i18n/locales/{zh,en}.json` | +3 键 |
| `apps/desktop/tests/unit/components/quick-add-utils.test.ts` | +参数化用例 |
| `apps/desktop/tests/unit/components/quick-add-analysis.test.tsx` | 新增 |
| `apps/desktop/tests/integration/quick-add-analysis-persistence.test.tsx` | 新增 |
| `spec/knowledge/behavior/desktop.md` | §8 补失败语义 |

## 权衡

- 不移植上游 wrapper 拆分：本地 `modalSessionRef`/`canApplyAsyncResult` 机制已在（2026-08-28 合并引入），单组件内即可实现会话绑定，避免无谓渲染层重构。
- 不移植持久化集成测试中的 `createSkillTestRuntime`（上游 skill 测试助手）：本地用 `configureRuntimePaths` + `initDatabase` 直建，依赖更少。

## 兼容与回滚

- 无 schema/IPC 契约变化；`UpdatePromptDTO` 用法不变。
- 回滚 = revert 单 commit；旧行为对已有数据无迁移需求（历史数据中已存在的 "Analyzing..." 占位标题不在本次清理范围，用户可手动改）。
