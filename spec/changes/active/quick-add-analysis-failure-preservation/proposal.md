# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-QADD-001`
- Exit condition: 快速添加在 AI 分析失败/创建失败/结果写入失败时不丢失、不污染数据，测试全绿

## Why

上游 PromptHub v0.6.3 修复 `97e2b51d`（fix(desktop): preserve quick additions when AI analysis fails），修复的真实缺陷在本分支同样存在：

1. `QuickAddModal` 分析模式先把占位标题 `t("quickAdd.analyzing")`（"Analyzing..."）写入数据库，再后台请求 AI。一旦创建后渲染进程关闭或分析请求失败，持久化记录会**永久留下进度占位标题**。
2. 分析失败时静默改写标题为回退标题，用户不知道发生了什么，也无法重试。
3. AI 返回无标题/模板占位（`[主题]`）的 JSON 时被当作成功，用 `parsedResult.title || createdPrompt.title` 兜底，可能把 `[主题]` 这类模板标记写进标题。
4. 快速添加按钮可被重复触发（仅靠 `isSubmitting` state 守卫，闭包竞态下会双创建）。

面向所有使用快速添加的用户；收益是数据不被占位符污染、失败可见可重试。

## Scope

- In scope:
  - `quick-add-utils.ts`：`QuickAddAnalysisResult.title` 改为必填、解析拒绝缺失/空白/模板标记标题、`getQuickAddFallbackTitle` 跳过整行模板标记
  - `QuickAddModal.tsx`：创建时即用可用回退标题落盘；`submittingRef` 防重入；分析失败/写入失败/创建失败分类报告（toast）；迟到结果绑定原记录与会话；onCreate 失败保留输入允许重试
  - i18n（zh/en）新增 3 个键：`quickAdd.createFailed`、`quickAdd.savedAnalysisFailed`、`quickAdd.analysisSaveFailed`
  - 测试：utils 单测扩展 + 行为单测（新文件）+ 渲染层→store→preload→IPC→SQLite 全链路持久化集成测试（新文件）
  - `spec/knowledge/behavior/desktop.md` Quick Add 小节补充失败语义
- Out of scope:
  - 上游 `QuickAddModal` wrapper/`QuickAddDialog` 拆分重构（本地单组件结构保留）
  - 生成模式（generate）的行为变化（本地与上游该路径已一致）
  - 上游 7 语言 locale（本地维持 zh/en）

## Risks

- `parseQuickAddAnalysisResult` 收紧后，既有调用方若依赖 `title?: string` 需要适配（当前只有 QuickAddModal 一处调用）。
- 集成测试引入 jsdom + 真实 SQLite + electron IPC 管道 mock，属于本仓库测试基建新用法，可能暴露环境差异。

## Rollback Thinking

- 变更集中在 2 个源文件 + 2 个 locale + 测试；revert 单个 commit 即可完全回退。
- 无 schema、契约、存储布局变化；失败路径的旧行为（静默回退标题）不受数据格式影响。

## Related Records

- 上游提交：`97e2b51d`（PromptHub v0.6.3，2026-11-21）
- 上游议题：#253（快速添加解析失败/占位标题）
- 稳定文档：`spec/knowledge/behavior/desktop.md` §8 Quick Add Prompt Creation
