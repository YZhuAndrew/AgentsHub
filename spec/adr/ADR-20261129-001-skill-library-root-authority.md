# ADR-20261129-001: 技能库目录权威

## Status

Proposed on 2026-11-29。实现、迁移与验证证据由变更
`spec/changes/active/skill-library-root-authority/` 记录；目标版本发布后转为 Accepted。

## Context

ADR-20260811-001 第 1 条把全部 AgentsHub 拥有的本地用户资产统一为 `data/` 下的版本化
canonical bundle。技能域按该模型落地为三层：

1. 内容真身：`data/skills/<id>/files/`。导入时 `.git` 被剥离，包内符号链接被拒绝
   （`packages/core/src/canonical-skill-library.ts` 的 `collectPackageFiles`）。
2. 可写投影：`cache/skill-workspaces/<id>/`，由 bundle 物化而来，可随时清理重建
   （`hydrateCanonicalSkillWorkspace`）。
3. 元数据与版本链：SQLite `skills` 与 `skill_versions` 表。

该模型带来四类问题。

**技能对用户不可见、不可直接用 git 操作。** 目录名是资源 ID；检查更新依赖重新浅克隆
后比较内容指纹，执行更新是整目录替换，整条链路没有 `git fetch` 或 `git pull`。

**三层副本的一致性维护成本高，同类事故反复。** 仅 2026-08 至 2026-09 就有多个变更在
修补该成本：

- `2026-08-15-storage-inventory-symlink-containment`：包内符号链接导致启动被拒。
- `2026-08-24-canonical-inventory-trash-tolerance`、
  `2026-09-02-canonical-inventory-os-metadata-tolerance`：存储根下的游离文件使启动校验失败。
- `2026-09-02-canonical-workspace-fingerprint-stability`、
  `canonical-skill-package-wipe-defense`：工作区投影与 bundle 载荷丢失或被擦除。
- `catalog-rebuild-preserves-skill-analysis`：目录重建时丢失仅存于数据库的派生字段。

**与生态惯例相悖。** vercel-labs/skills 采用“共享目录加软链分发”；gh extension 与
vim-plug 采用“保留 `.git` 的目录，更新即 git pull”。

**同一台机器上两套技能库并存。** 2026-11-29 对一台现有安装的只读测量：用户自管目录
内有 166 个保留 `.git` 的技能，AgentsHub 托管 294 个，两者仅 35 个同名；各平台技能目录
里的软链分别指向 bundle、cache 工作区与用户目录三种位置。

上游把克隆挡在权威树之外的硬技术理由是权威树拒绝符号链接（git 检出会合法产生链接）。
该约束对技能库目录不适用，因为技能库目录位于 `data/` 之外。

## Decision

1. **新增外部权威资产类别。** 技能包内容由用户选定的一个或多个技能库目录下的目录持有，通常
   是 git 仓库；其权威是该目录及其远端仓库。技能包内容不再属于 AgentsHub 拥有的用户资产。
2. **AgentsHub 只拥有可重建的索引与偏好。** 技能库索引（`skills` 表）、来源绑定、用户
   偏好（标签、收藏、停用）与派生分析（AI 分类）保存在 SQLite。除用户偏好列外，全部可
   仅凭技能库目录重建。
3. **发现规则。** 每个技能库目录的一级子目录是一个仓库单元；深度不超过 2 的
   `SKILL.md` 自动纳入。更深的技能由用户按仓库挑选。
4. **安装即克隆。** git 来源克隆到技能库目录并保留 `.git`；非 git 来源落盘为普通目录。
5. **更新即快进。** 检查更新是 `git fetch` 后比较；执行更新是快进合并；本地修改就是
   git 工作树状态；回传是在技能目录内直接提交并推送。技能目录可以在应用外移动，也可以在应用内移动到另一个技能库目录，两者都由索引与分发链接跟随。
6. **分发即软链。** 平台安装是在平台技能目录下创建指向技能目录的目录级软链。
   仅支持复制的平台，以及软链创建失败时，复制并明确告知。
7. **版本历史交给 git。** 应用内版本快照对技能域退役。`skill_versions` 表与既有数据
   保留，不再新增写入。
8. **备份与导出只输出清单。** 技能域导出来源清单（名称、库内相对路径、来源地址、分支、
   提交、是否含未提交修改），不打包技能文件。
9. **规则修订范围。** ADR-20260811-001 第 1 条对技能域不再适用，其余资源域不变。
   `spec/rules/storage-evolution-rules.md` 增加外部权威资产类别条款。

## Alternatives

| 选项 | 收益 | 代价与风险 | 结论 |
| --- | --- | --- | --- |
| 维持 bundle、cache 投影与数据库三层 | 可清理重建；备份面只覆盖 `data/` | 技能对用户不透明；无 git 能力；一致性事故反复 | Rejected |
| 双轨过渡：托管副本走旧模型，新导入与用户目录走新模型 | 旧数据零迁移 | 两套真相源并存，复杂度高于现状 | Rejected |
| 仅增加链接视图，不改存储 | 改动最小 | 两套技能库并存的混乱不变 | Rejected |
| 在 `data/skills/<id>/files/` 内保留 `.git` 的单一副本 | 副本数减少 | 与权威树拒绝符号链接的不变量冲突；目录名仍是资源 ID，对用户不可见 | Rejected |
| 技能库目录加 git 仓库为权威，数据库降为索引 | 单一真相源；原生 git 工作流；技能域退出权威树一致性校验 | 需要一次性迁移；技能文件退出备份范围 | Accepted |

## Consequences

- Positive: 技能内容在磁盘上只有一份，位于用户可见、可编辑、可用 git 操作的目录。
- Positive: 更新、本地修改检测、回传都复用 git 原生语义，不再需要克隆缓存、暂存替换与
  工作区物化。
- Positive: 技能域退出 `data/`，存储根下的游离文件、OS 元数据与包内符号链接不再能通过
  技能域使启动失败。
- Negative: 技能文件不再进入 AgentsHub 的备份、同步与便携导出；跨设备迁移依赖重新克隆。
- Negative: 应用内版本快照与回滚对技能域不再提供。
- Compatibility/migration: 现有托管技能一次性落盘到用户选定的技能库目录；同名且内容一致的采用
  已有目录，不一致的托管副本进入迁移待办区；指向旧托管路径的软链原子重绑。旧 bundle
  保留一个版本周期作为回滚依据。数据库变更为增量列，旧版本可降级启动。
- Verification: 临时目录 fixtures 覆盖发现、对账、克隆、软链、快进、冲突与迁移；本地裸
  仓库充当远端，不依赖网络；迁移在真实历史数据的副本上演练；中断与重跑验证幂等。

## Links

- Requirement: `spec/changes/active/skill-library-root-authority/specs/skills/spec.md`
- Requirement: `spec/changes/active/skill-library-root-authority/specs/data-storage/spec.md`
- Change: `spec/changes/active/skill-library-root-authority/`
- Rule: `spec/rules/storage-evolution-rules.md`
- Supersedes / superseded by: refines ADR-20260811-001 for the Skill domain only
