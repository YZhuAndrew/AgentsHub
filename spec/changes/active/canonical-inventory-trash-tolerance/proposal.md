# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-CAN-001`
- Exit condition: 规范图库存校验容忍应用自管 `.trash` 目录；prompt 新建/编辑失败对用户可见且不丢表单内容；验证全绿。

## Why

2026-08-19 起安装版（v0.8.2/v0.8.3）出现「新建 prompt 保存无效」：弹窗关闭但列表无新条目、数据库无行。根因是应用回收站流程在
`<dataRoot>/.trash/cache/prompt-workspace/...` 留下游离文件后，规范图库存扫描器
（`packages/core/src/prompt-canonical-import.ts` 的 `inventoryRoot`/`verifyInventory`）
把 `.trash` 子树当作未申报内容，抛出 `canonical graph file inventory count mismatch`。
在 `canonical-files` 权威模式下，`CanonicalPromptCoordinator.mutate()` 将全部 prompt/folder
变更与规范图发布包在同一事务内，发布失败导致整个事务回滚——新建、编辑、删除、移动、标签改名
全部静默失效。startup.log 中 8/15 的 `.DS_Store` 失败与 8/23 的 bootstrap 失败属同类问题。

同时暴露第二个缺陷：IPC 创建失败仅 `console.error`，弹窗照常关闭并清空表单，用户输入丢失且无任何提示。

## Scope

- In scope:
  - `packages/core/src/prompt-canonical-import.ts`：库存遍历跳过 data 根目录下的 `.trash` 目录。
  - `apps/desktop` renderer：新建 prompt 失败时保留表单内容并以 toast 展示原因（i18n ×7 locale）。
  - `apps/desktop` main：`PROMPT_CREATE` handler 中 DB 提交后的工作区同步失败不再使 IPC 整体 reject。
  - 本机 remediation：隔离安装版数据目录中的游离文件（移动而非删除，独立于代码修复）。
- Out of scope:
  - 不放宽 `verifyInventory` 对真正未知路径的硬失败策略。
  - 不重构 canonical 发布事务边界。
  - 编辑弹窗等其他入口的静默吞错排查（记录为后续 issue）。

## Risks

- 跳过 `.trash` 可能掩盖真实损坏？不会：`.trash` 是 prompt-workspace 自管的回收站目录，
  其内容按定义不属于规范图清单；清单内的 prompts/ 等前缀仍逐一哈希校验。
- toast 文案涉及 i18n，需同步 7 个 locale，漏加会被回归测试拦截。

## Rollback Thinking

- core 改动为单点遍历规则，回滚即恢复原硬失败行为。
- renderer/main 改动相互独立，可单独回退。
- 本机隔离文件保留在 `~/prompthub-trash-quarantine-20260824/`，可随时移回。

## Related Records

- Issue: 待建（保存无效 + 静默吞错）
- ADR: 无新增
- Stable workflow/knowledge docs: `spec/knowledge/behavior/` canonical 权威模式相关文档（converge 阶段核对）
