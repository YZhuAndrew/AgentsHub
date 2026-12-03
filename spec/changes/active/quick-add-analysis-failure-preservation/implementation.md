# Implementation

## 实际落地（2026-12-03）

### 代码变更

- `quick-add-utils.ts`：
  - `getQuickAddFallbackTitle` 跳过整行模板标记（`[主题]`），取下一行；`[Review] Summarize` 等前缀行不受影响。
  - `QuickAddAnalysisResult.title` 改为必填；`parseQuickAddAnalysisResult` 对缺失/空白/模板标记标题返回 null，调用方将其归入分析失败。
- `QuickAddModal.tsx`：
  - `handleCreate` 拆为防重入壳（`submittingRef` + 会话守卫的 `finally`）与 `createPrompt` 主体。
  - 分析模式创建记录时直接落盘可用回退标题，删除 "Analyzing..." 占位路径。
  - `onCreate` 返回 null/抛错 → `quickAdd.createFailed` toast、输入保留、可重试、不触发 AI。
  - 分析失败（网络/不可解析/无可用标题）→ `quickAdd.savedAnalysisFailed`（含标题插值），已存记录不动。
  - 结果写回失败 → `quickAdd.analysisSaveFailed`，不做第二次破坏性改写。
  - `onClose()` 与 `setIsSubmitting(false)` 均按 `canApplyAsyncResult(session)` 守卫，迟到完成不影响重开的新会话。
  - `onCreate` prop 类型收紧为 `Promise<Pick<Prompt, "id"> | null | undefined>`（原 `Promise<any>`）。
  - **与上游的结构差异**：本地弹窗关闭后不卸载（上游 wrapper 每次打开重挂载、ref 天然隔离）。后台分析改为脱离创建路径异步执行（`runBackgroundAnalysis`，void + 兜底 catch），创建路径不在慢 AI 请求上持锁，避免卡死下一次会话；分析绑定各自输入与记录 ID 的语义与上游一致。
- i18n：zh/en 各新增 `quickAdd.savedAnalysisFailed` / `analysisSaveFailed` / `createFailed`（文案取自上游 en/zh 原文；上游另有 5 语言，本地不适用）。

### 测试

- `quick-add-utils.test.ts`：+参数化不可解析元数据 5 例、模板标记回退标题 3 断言。
- `quick-add-analysis.test.tsx`（新，9 用例）：即时落盘标题、乱序结果绑定各自记录、四类失败输入（空对象/空标题/非 JSON/网络错误）保留并报告、写回失败单次报告、创建失败（null/throw）保留输入可重试、防重入 + 旧会话完成不关新弹窗。
- `quick-add-analysis-persistence.test.tsx`（新，集成）：jsdom + `vi.mock("electron")` 进程内 IPC 管道 + `configureRuntimePaths` 临时目录 + `@agentshub/db` `initDatabase` 真实文件库 + 生产 `registerPromptIPC` + 真实 preload `promptApi`；渲染层→store→database 服务→preload→IPC→SQLite 全链路生产代码，仅 AI 响应与 Electron 传输替换；验证并发创建、失败隔离、迟到结果绑定，及 `closeDatabase` 后同路径重开数据保持。

### 验证记录

- 先红后绿：实现前 16 failed / 10 passed（占位标题、静默回退、未捕获创建异常等按预期失败）；实现后 26/26 passed。
- `pnpm typecheck`（desktop）：通过。
- Scoped ESLint（6 个变更文件，--max-warnings 0）：通过。
- 全量 `pnpm exec vitest run`（desktop）：见 tasks.md T-QADD-006 勾选时的结果记录。

### 执行期偏差

- 上游 `createPrompt` 在 await 内等待后台分析完成（依赖其 wrapper 重挂载释放锁）；本地结构下照搬会卡死重开会话（首跑测试暴露），改为脱离异步执行。语义结果一致：提交锁只在创建路径持有，分析生命周期与记录绑定不变。
- 未移植上游 `QuickAddModal`/`QuickAddDialog` wrapper 拆分（本地单组件 + 既有会话机制已满足）。

### 稳定文档同步

- `spec/knowledge/behavior/desktop.md` §8：补占位标题禁入持久化数据、失败分类语义、提交锁不得跨越慢 AI 请求三条边界。
