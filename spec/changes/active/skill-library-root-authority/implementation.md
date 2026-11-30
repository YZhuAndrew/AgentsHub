# Implementation: skill-library-root-authority

## Status

- Phase: plan
- Status: in-progress（需求、设计、任务与执行手册已就绪，尚未开始实现）
- Primary requirement: `FR-SKL-001`

## Baseline

待 `T-SKL-003` 填写各包测试、类型检查与 lint 的实际结果。

## Shipped

- 尚无实现代码。
- 规划产物：`spec/adr/ADR-20261129-001-skill-library-root-authority.md`（Proposed）、本变更的
  proposal、两份 delta spec、design、tasks 与 `executor-runbook.md`。

## Verification

尚未执行。各里程碑的命令与结果按任务逐条追加于此，格式为“任务、改动文件、命令、结果、跳过项”。

## Planning Facts

规划期只读核实的现状数据，供执行者参考。除标注外均为 2026-11-29 的代码走读或只读测量。

- 现有安装：技能行 294，版本快照 233，工作流 0。来源地址为 GitHub 的 294 行中有 160 行带
  `source_directory`（集合仓库子技能），对应 191 个不同仓库，其中 6 个仓库含多个技能。
  `local_repo_path` 有 293 行指向 cache 工作区，1 行指向 bundle，没有任何一行是外部目录。
- 用户自管技能目录：75 个仓库单元，深度 1 与 2 共 166 个技能，深度 3 及更深 1127 个。
  与托管库同名 35 个，其中 17 个内容指纹一致，18 个不一致。库内有 3 组同名技能。
- 分发软链：指向旧 bundle 与 cache 工作区的软链共 107 条，分布在 10 个平台技能目录。
  平台激活记录共 123 条，其中一个平台目录有 23 条记录但目录内没有任何对应安装。
- 体积：`data/skills/` 641 MB、7228 个文件；`cache/skill-workspaces/` 165 MB、1878 个文件；
  托管 bundle 的 `files/` 共 6238 个文件、572 MB。
- 所有技能写操作汇合于 `core/canonical-skill-db.ts` 的 `mutate`、`create` 与
  `finalizePackageInstall`，`publishCanonicalSkill` 的唯一调用方是该类。
- 分发链路对软链源的位置无感，源路径在 `ipc/shared.ts` 的 `ensureLocalRepoPath` 与
  `resolveRepoPath` 解析，对非托管路径在目录存在时直接返回。
- 更新链路没有 `git fetch` 或 `git pull`，检查更新是浅克隆到 `cache/skill-clone-cache/` 后比较
  内容指纹，执行更新是整目录替换。
- `skill:deleteAll` 会对 `getSkillsDir()` 的返回值执行递归删除
  （`ipc/version-handlers.ts:120-134`）。
- 启动校验把 `data/skills/` 下每个子目录当 bundle 全量校验，任何非目录条目使整个影子读取
  失败并进入恢复模式（`core/canonical-storage-shadow.ts:394-395`、`:404`）。
- 代码走读结论，未运行验证：`isManagedRepoPath` 只认 `cache/skill-containers`，回传入口
  （`ipc/repo-publish-handlers.ts:83-88`）因此对当前布局下的全部技能抛出
  `LINKED_LOCAL_UNSUPPORTED`；扫描页对指向 cache 工作区的软链会判为非 AgentsHub 管理。
- `childBundlePaths` 对 `.DS_Store` 的容忍是工作区未提交改动，HEAD 上仍会抛错。

## Analyze

- Traceability complete: 全部 FR 与 NFR 在 `design.md` 的 Traceability 表中有设计、验证与任务。
- Conflicts/blockers resolved: 与 `spec/knowledge/behavior/skills.md` 第 2、2.1、2.2、3、4 节及
  `spec/rules/storage-evolution-rules.md` 的冲突已由用户在 2026-11-29 决策解决，记录于
  ADR-20261129-001。无 `[待确认]`。

## Converge

待实现后填写。

- Stable workflow/knowledge/rules synced: 待 `T-SKL-095`
- Issues/releases/ADRs/indexes synced: 待 `T-SKL-097`
- Final change destination:
  `spec/changes/archive/<YYYY>/<MM>/<YYYY-MM-DD>-skill-library-root-authority/`

## Synced Docs

- `spec/adr/ADR-20261129-001-skill-library-root-authority.md`（新增，Proposed）
- `spec/changes/index.md`（新增本变更条目）

## Follow-ups

- `skill-get-all-meta-projection` 已规格化未实施，其列表瘦身目标与本变更的索引模型重叠，
  实现时应合并评估。
- `canonical-domain-os-metadata-tolerance`、`canonical-skill-package-wipe-defense`、
  `catalog-rebuild-preserves-skill-analysis` 所防御的问题在技能域启用后不再触发；这三个变更的
  技能域部分可据此收敛，其余资源域的部分保持有效。
- 外部扫描接口 `skill:scanLocalPreview` 只校验参数是数组，不校验元素是绝对路径字符串
  （`ipc/crud-handlers.ts:266-280`），不在本变更范围，建议单独登记问题。
