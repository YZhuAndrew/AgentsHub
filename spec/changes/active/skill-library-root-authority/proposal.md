# Proposal: skill-library-root-authority

## Phase And Status

- Phase: plan
- Status: in-progress
- Primary requirement: `FR-SKL-001`
- Exit condition: 里程碑 M0 至 M7 的任务全部完成；桌面端、core、shared、db 与 CLI 的类型检查、lint 与单元测试全绿；迁移在真实数据的副本上演练通过；稳定文档与规则同步完成；ADR-20261129-001 转为 Accepted。

## Why

用户对技能管理的要求是目录说了算：可以设置一个或多个技能文件夹，其中所有可用技能都纳入管理；可以继续用 git 更新，也能看到并提交自己的修改；把技能安装到其他工具就是创建软链；下载新技能就是克隆到技能文件夹；也可以直接在文件系统中移动技能。

当前实现与这个要求是方向性差异，不是功能缺口。技能内容发布在 `data/skills/<id>/files/`，`.git` 在导入时被剥离，再物化为 `cache/skill-workspaces/<id>` 可写投影，SQLite 保存元数据与版本链。结果是：

- 技能对用户不可见。目录名是资源 ID，用户无法在应用外用 git 更新或提交。
- 没有 git 能力。检查更新是重新浅克隆后比较内容指纹，执行更新是整目录替换，整条链路没有 `git fetch` 或 `git pull`。
- 同一台机器上两套技能库并存。用户自管目录里保留 `.git` 的技能与应用托管的技能几乎不重合，各平台技能目录里的软链分别指向 bundle、cache 工作区与用户目录三种位置。
- 一致性成本反复变成事故。2026-08 至 2026-09 有多个变更在修补同一类问题：包内符号链接导致启动被拒、存储根下的游离文件使启动校验失败、bundle 载荷被擦除、工作区投影丢失、目录重建丢失派生字段。
- 在途的回传功能在当前布局下不可用。`isManagedRepoPath` 只认 `cache/skill-containers`，而技能目录解析到 `cache/skill-workspaces`，回传入口因此对所有技能抛出 `LINKED_LOCAL_UNSUPPORTED`。该结论来自代码走读，未运行验证。

用户已确认四项取舍：彻底切换到目录即真相；迁移时同名技能两边都不丢；发现深度默认两层；先收尾在途工作再开始实现。

## Scope

- In scope:
  - 多个技能库目录的设置、校验与设置界面（`FR-SKL-001`）。
  - 在文件系统中移动技能后，索引与分发链接跟随新位置（`FR-SKL-019`）。
  - 应用内把技能或整个仓库移动到另一个技能库目录（`FR-SKL-020`）。
  - 深度不超过 2 的目录发现与索引对账，用户列保留（`FR-SKL-002`、`FR-SKL-004`）。
  - 技能读写直通技能目录，数据库降为派生投影（`FR-SKL-003`）。
  - 安装即克隆并保留 `.git`，非 git 来源落盘为普通目录（`FR-SKL-006`）。
  - 分发即软链，卸载与删除保守化（`FR-SKL-007`、`FR-SKL-008`）。
  - git 更新、本地修改展示、回传与关联远端（`FR-SKL-009`、`FR-SKL-010`、`FR-SKL-011`）。
  - 同名冲突、包内符号链接与统一忽略规则（`FR-SKL-005`、`FR-SKL-012`）。
  - 安全扫描时点、版本历史退役与导出来源清单（`FR-SKL-013`、`FR-SKL-014`、`FR-SKL-015`）。
  - 现有托管技能的一次性迁移与软链重绑（`FR-DST-003`、`FR-DST-004`）。
  - canonical bundle 技能发布、工作区物化、克隆缓存与暂存替换链路退役（`FR-SKL-016`）。
  - CLI 与桌面端共用同一份技能库目录列表与同一索引。
  - ADR、存储演进规则与稳定文档同步。
- Out of scope:
  - 不对技能库目录做递归文件监听；外部改动靠启动扫描、窗口重新聚焦校验与手动刷新发现。
  - 不提供合并冲突解决界面；本地与远端分叉时提示用户在终端处理。
  - 不跟随技能库根目录下的符号链接。
  - 不删除 `skill_versions` 表与既有快照数据。
  - 不改动 prompt、rule、mcp、agent 等其他资源域的 canonical 模型。
  - 不做 PR 或分支提案流程，回传直接推送到来源分支。
  - 不自动纳入深度 3 及更深的技能。

## Risks

- 跨卷移动需要复制后删除源目录：源目录是用户的 git 仓库。缓解方式是先复制到目标的隐藏临时目录，按完整文件清单与哈希校验，通过后才删除源，并用移动日志支持中断恢复。
- 多目录下的移动识别：技能目录在目录之间移动后，索引靠名称与 `SKILL.md` 内容哈希找回原行，分发软链靠激活记录重绑。缓解方式是恰有一个候选时才继承，重绑只作用于 AgentsHub 创建的链接。
- 迁移规模大且不可重复：现有托管技能包含大量集合仓库子技能。缓解方式是迁移只读取旧 bundle 而不修改它，使用持久化日志逐项记录进度，重跑时跳过已完成项，并在真实数据副本上演练。
- 误删用户的 git 仓库：技能源从可清理缓存变为用户资产后，任何递归删除的后果都从“丢缓存”变成“丢仓库”。缓解方式是删除保守化，并用测试断言全路径不存在未经确认的递归删除。
- 执行者能力有限：本次改动面覆盖 core、db、shared、desktop 主进程、渲染层与 CLI。缓解方式是里程碑切分，每个里程碑可独立验证，里程碑之间必须停下等待确认。
- 降级回滚：旧版本读取新增列后的数据库。缓解方式是数据库只做增量列变更，旧 bundle 在迁移后保留一个版本周期。
- 平台差异：仅支持复制的平台与需要管理员权限才能创建软链的平台。缓解方式是保留复制降级与结构化降级结果。
- 安全门禁时点变化：扫描从“落盘前”移到“落盘后、分发前”。缓解方式是分发门禁必须先落地，再放开落盘路径。
- 与在途变更的语义重叠：回传、更新克隆复用、仓库来源、批量更新对话框、部署脏目标守卫等变更的执行路径被本变更改写。缓解方式是前置里程碑先收尾这些变更，并在各自的实施记录中标注被本变更取代的部分。

## Rollback Thinking

- 迁移前创建安全点。迁移过程不修改 `data/skills/` 下的 bundle，只读取。
- 迁移把每条软链的旧目标写入日志。回滚时按日志把软链恢复到旧目标，并回退应用版本。
- 数据库变更为增量列。旧版本启动时忽略新增列，并继续从保留的 bundle 读取技能。
- 旧 bundle 在迁移验证通过后保留一个版本周期，之后由独立清理任务删除。

## Related Records

- Issue: none
- ADR: `spec/adr/ADR-20261129-001-skill-library-root-authority.md`（refines ADR-20260811-001 for the Skill domain only）
- Stable workflow/knowledge docs:
  - `spec/knowledge/behavior/skills.md`（第 2、2.1、2.2、3、4 节）
  - `spec/knowledge/structure/data-layout-v0.5.5-zh.md`
  - `spec/knowledge/reference/agent-platforms.md`
  - `spec/rules/storage-evolution-rules.md`
- 受影响的活动变更:
  - `skill-my-repos-sync-back`
  - `skill-source-update-clone-reuse`
  - `skill-github-repo-sources`
  - `skill-batch-update-dialog`
  - `skill-deploy-dirty-target-guard`
  - `catalog-rebuild-preserves-skill-analysis`
  - `canonical-skill-package-wipe-defense`
  - `canonical-domain-os-metadata-tolerance`
