# Implementation

## Status

- Phase: converge
- Status: completed — published in AgentsHub v0.8.4 (release run 32708492490,
  draft promoted to latest on 2026-08-24).

## Shipped

- `packages/core/src/prompt-canonical-import.ts`：`inventoryRoot()` 跳过 data 根级
  `.trash` 目录（仅目录形态；普通文件仍走既有完整性硬失败）。
  修复安装版 v0.8.2/v0.8.3「新建 prompt 保存无效」：游离的
  `.trash/cache/prompt-workspace/...` 文件曾使每次规范图发布抛
  `canonical graph file inventory count mismatch`，导致
  `CanonicalPromptCoordinator.mutate()` 整体回滚全部 Prompt/folder 变更。
- `apps/desktop/src/renderer/components/prompt/CreatePromptModal.tsx`：
  `onCreate` prop 改为可等待（返回 `Prompt | null`）；保存期间禁用创建按钮并防重复提交；
  失败（null 或 reject）保留表单内容不关闭，reject 时经 toast 展示
  `prompt.createFailed`（含具体原因）。
- `apps/desktop/src/renderer/components/layout/TopBar.tsx`：引入 `useToast`，
  `handleCreatePrompt` catch 分支 toast 展示失败原因后仍返回 null。
- i18n：`prompt.createFailed` 新增于 en / zh / zh-TW / ja / fr / de / es 全部 7 个 locale。
- `apps/desktop/src/main/ipc/prompt.ipc.ts`：PROMPT_CREATE 中 DB 提交后的
  `syncPrompts([created.id])` 失败降级为告警日志，不再使 IPC 整体 reject。
- 本机 remediation（非代码）：将
  `~/Library/Application Support/PromptHub/data/.trash`（仅含该游离文件）
  整体移动至 `~/prompthub-trash-quarantine-20260824/data/.trash`，安装版 0.8.3 无需等新版本即恢复可用。

### Tests

- `packages/core/tests/prompt-canonical-import-os-metadata.test.ts`：
  +`.trash` 游离文件容忍、+根级 `.trash` 普通文件仍拒绝（describe 更名为
  non-content artifacts）。
- `packages/core/tests/canonical-prompt-graph-db.test.ts`：
  +coordinator 级回归——`.trash` 游离文件存在时 `CanonicalPromptDB.create`
  成功且发布后的图包含新行（复现生产故障路径）。
- `apps/desktop/tests/unit/components/create-prompt-modal.test.tsx`：
  +失败(null)保留表单不关闭、+reject 显示原因 toast 且保留表单、+成功才清空并关闭。
- `apps/desktop/tests/unit/main/prompt-ipc-create-resilience.test.ts`（新增）：
  提交后同步抛错仍返回已创建行；DB 插入本身失败仍 reject 且不触发同步。

## Verification

- `TEST-CAN-001`:
  - Command: `cd packages/core && pnpm vitest run tests/prompt-canonical-import-os-metadata.test.ts tests/canonical-prompt-graph-db.test.ts`
  - Result: 实现前 2 个新用例按预期失败（报错与生产一致）；实现后 7/7 通过。
  - Skipped/warnings: 无。
- core 全量：`packages/core && pnpm vitest run` → 54 files / 521 tests 全过；core typecheck 通过。
- `TEST-PDC-001` / `TEST-PDC-002`:
  - Command: `cd apps/desktop && pnpm vitest run tests/unit/components/create-prompt-modal.test.tsx tests/unit/main/prompt-ipc-create-resilience.test.ts`
  - Result: 7/7 通过。
  - Skipped/warnings: 无。
- desktop 全量：`pnpm test -- --run` → 622 files / 5550 tests 全过
  （TopBar 测试曾因缺 ToastProvider 批量失败，已按其他组件测试惯例补包裹后全绿）。
- lint / typecheck：根 `pnpm lint`（含 file-size gate 与 desktop eslint --max-warnings 0）、
  desktop 与 core typecheck 均通过。
- release harness `pnpm verify:release:quick`：
  - 第 1 次：26/28 通过。`governance-spec` 失败系新建变更文件夹未登记索引，
    运行 `pnpm spec:index` 重建后 `pnpm spec:test` 全过（含 22 个变更 traceability）。
  - `web-test` 第 1 次失败经 stash 基线对照确认为**既有问题**，与本次变更无关；
    已记录 `spec/issues/active/ISS-20260824-001-web-test-env-coupling-flake.md`
    （全量并发跑间歇失败、单文件必过；形态为 409 Username already exists 或
    收集期 JWT_SECRET 缺失；第 2 次完整 harness 中该关卡通过，印证间歇性）。
  - 第 2 次：**29/29 全部通过**（Total 575.8s）。

## Analyze

- Traceability complete: 是（FR-CAN-001 / FR-PDC-001 / FR-PDC-002 → DES → TEST → T 全链）。
- Conflicts/blockers resolved: 无阻塞冲突。测试先行在 core 部分严格成立；
  renderer/main 部分实现先于测试落地，测试随后补齐并通过（记录为流程偏差）。

## Converge

- Stable workflow/knowledge/rules synced: 待 harness 完成后核对
  `spec/knowledge/behavior|structure` 中 canonical 权威模式描述是否需补充 `.trash` 约定。
- Issues/releases/ADRs/indexes synced: 待办（建议 issue 记录「prompt 变更静默失效」缺陷；
  编辑弹窗同类吞错排查记 follow-up issue）。
- Final change destination: 完成后归档至 `spec/changes/archive/2026/08/2026-08-24-canonical-inventory-trash-tolerance/`。

## Synced Docs

- （converge 阶段填写）

## Follow-ups

- 排查 EditPromptModal / QuickAddModal / ImagePromptReverseModal 等入口是否存在同样的
  静默吞错与表单丢失问题。
- 评估 `.trash` 内文件的来源（generation cache eviction 链路）是否有更早拦截点，
  避免垃圾数据进入 canonical 数据根。
