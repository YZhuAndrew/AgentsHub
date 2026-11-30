# Proposal: skill-deploy-dirty-target-guard

## Why

把技能部署到平台目录时，两条路径都会无条件删除已存在的目标再写入：

- copy 路径 `copySkillRepoToPlatform`（`skill-installer-platform.ts` 内 `fs.rm(targetDir)`）；
- symlink 路径部署前的 `fs.rm(platformSkillDir)`；
- Cherry Studio 强制 copy 路径同样直接覆盖。

symlink 部署的真身在 canonical 库，覆盖无风险；但 copy 类部署（软链失败回退 copy、Cherry Studio 强制 copy、legacy `SKILL_INSTALL_MD` 通道）会在目标平台目录里产生独立副本。用户若直接编辑过该副本，下次部署会被静默清掉，没有任何提示。skills-hub 同类工具对此有内容哈希守卫（内容不一致才提示覆盖），AgentsHub 缺这层保护。

## Scope

- 新增主进程守卫模块 `skill-deploy-target-guard.ts`：部署覆盖前判定目标状态
  `absent | ours-symlink | unmodified-copy | modified-copy`。
- `PlatformActivationRecord` 增加可选 `deployedFingerprint`：部署成功后记录部署时 canonical 侧目录指纹；重部署时若目标指纹等于记录值，说明自上次部署后无人改动，即使 canonical 已更新也静默覆盖（正常更新场景）。
- 两条部署路径与 Cherry Studio 路径接入守卫：`modified-copy` 且调用方未显式确认时返回结构化 `dirtyTarget` 结果而不是覆盖。
- IPC `SKILL_INSTALL_MD` / `SKILL_INSTALL_MD_SYMLINK` 增加可选末参 `options.overwriteDirtyTarget`；preload 同步签名；渲染层调用点收到 `dirtyTarget` 时弹确认框，确认后带 force 重调。
- i18n 确认文案 ×7 locale。

## Non-goals

- 不改共享全局目标 `~/.agents/skills`（已有 `managed-clean / managed-modified` 语义）。
- 不做本地修改合并/三方向合并，只做「提示后覆盖」。
- 不改 uninstall 行为。
- 不为 symlink 指向 canonical 的部署增加指纹开销（realpath 快速路径）。

## Risks

- 指纹计算对大技能目录有 IO 成本：只在目标为真实目录时计算，symlink 快速路径零成本。
- 激活状态文件缺失/损坏时退化为「无记录 → modified-copy 提示」：宁多提示一次，不静默覆盖。
- 老版本部署的 copy 副本没有 `deployedFingerprint` 记录：首次重部署会多一次确认，之后有记录。

## Impacted flows

从我的技能部署/重部署到平台（项目 Skill 部署、Agent Skill 纳管部署、Agent 资产面板部署）、Cherry Studio copy 部署、legacy `skill:installMd` 通道。
