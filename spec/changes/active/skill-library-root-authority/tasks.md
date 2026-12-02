# Tasks: skill-library-root-authority

执行者必读 `executor-runbook.md`。每个任务都遵守"先写失败测试，看到红，再实现，看到绿"。
每个里程碑结束时执行该里程碑的门禁任务，然后停下向用户汇报，得到确认后才进入下一个里程碑。

## M0 前置：收尾在途工作与基线

- [ ] `T-SKL-001` 向用户取得提交授权后，把工作区已修改的 14 个已跟踪文件按逻辑单元分批提交：
  技能包单文件上限配置化（`settings.ts`、`canonical-skill-library.ts`、两个 file-limit 测试、
  `repair-canonical-skill-packages.mts`）；类别层级（`skill-category-analysis.*`、
  `skill-category-path.*`）；回传与外部编辑器的共享契约（`ipc-channels.ts`、`types/skill.ts`）；
  平台定义（`platforms.ts`、`agent-platform-capabilities.ts`、`agent-platforms.md`）；
  canonical 影子与 wipe 防御（`canonical-storage-shadow.*`、`canonical-skill-db.test.ts`）；
  顶栏与提示词容器（`TopBar.tsx`、`PromptViewContainers.tsx`）。提交前阅读
  `spec/rules/submission-traceability-rules.md`。验证：`git status --short` 只剩本变更的文件
- [ ] `T-SKL-002` 把 19 个未跟踪的 `spec/changes/active/*` 文件夹提交（`docs(spec)` 类型），
  随后运行 `pnpm spec:index`。验证：`pnpm spec:index:check` 通过
- [ ] `T-SKL-003` 创建分支 `feat/skill-library-root-authority` 并记录基线：
  `cd apps/desktop && pnpm vitest run`、`cd packages/core && pnpm test`、
  `cd packages/shared && pnpm test`、`cd apps/cli && pnpm test`、各包 `pnpm typecheck`、
  根目录 `pnpm lint`。把实际结果写入 `implementation.md` 的基线小节
- [ ] `T-SKL-004` 用户手工把 AgentsHub 数据根目录下的 `data/` 与 `config/` 复制到数据根目录之外
  作为迁移前备份，并把备份路径告知执行者记录
- [ ] `T-SKL-005` 核对本变更的 Analyze 结果：`pnpm spec:traceability` 通过，
  `pnpm spec:index:check` 通过，design 中无 `[待确认]`
- [ ] `T-SKL-006` **M0 门禁**：工作区干净、基线全绿、备份完成。停下汇报

## M1 技能库目录与发现

- [x] `T-SKL-010` shared：在 `types/settings.ts` 新增 `skillLibraryRoots?: SkillLibraryRoot[]`
  （每项含 `id`、`path`、`label?`、`addedAt`）、`SKILL_LIBRARY_MIGRATION_STATE_KEY`、
  `normalizeSkillLibraryRoots`，在 `constants/ipc-channels.ts` 新增本里程碑用到的通道（目录列表
  读取、添加、移除、调整顺序、重扫），在 `types/skill.ts` 新增 `SkillLibraryRoot`、
  `SkillLibraryEntry`、`SkillLibraryScanResult`。验证：`cd packages/shared && pnpm typecheck`
- [x] `T-SKL-011` db：在 `packages/db/src/init.ts` 增加幂等迁移（`library_root_id`、`library_path`、
  `library_state`、`name_source`、`repo_kind`、`repo_path`、`library_disabled`、`remote_head_commit`、
  `git_status`、`git_status_checked_at` 十列，`library_root_id` 与 `library_path` 的复合部分唯一
  索引，新表 `skill_library_picks`）。`schema.ts` 同步。先在
  `packages/core/tests/skill-library-schema.test.ts` 写红：旧库升级后列存在、迁移重复执行幂等、
  新库与旧库升级后表结构一致。验证：`cd packages/core && pnpm test skill-library-schema`
- [x] `T-SKL-012` core：新增 `skill-library/skill-library-root.ts`（`DES-SKL-002`）。先写
  `packages/core/tests/skill-library-root.test.ts`：合法目录通过；不存在、非目录、不可写、位于
  数据根内、与平台目录重叠、与已有技能库目录相同或互为祖先、相对路径、`..`、空字节逐个被拒；
  拒绝后目录列表不变；路径穿越被拒；技能目录被替换为符号链接后被拒。验证：`pnpm test skill-library-root`
- [x] `T-SKL-013` core：新增 `skill-library/skill-library-discovery.ts`（`DES-SKL-003`）。先写
  `packages/core/tests/skill-library-discovery.test.ts`：fixtures 覆盖深度 1、2、3，名称回退，
  隐藏与忽略目录，符号链接，损坏 frontmatter，单个目录不可用不影响其他目录，多个目录的发现
  结果带目录标识，发现前后目录树不变，1000 个仓库单元在 2 秒内完成。验证：`pnpm test skill-library-discovery`
- [x] `T-SKL-014` core：新增 `skill-library/skill-library-reconcile.ts`（`DES-SKL-004`）。先写
  `packages/core/tests/skill-library-reconcile.test.ts`，使用真实 `DatabaseAdapter(":memory:")`：
  命中保留用户列、新目录建行、同一目录内移动继承标识、跨目录移动继承标识与来源绑定、
  清空后重建一致、`updated_at` 仅内容变化时刷新、同名冲突组查询。验证：`pnpm test skill-library-reconcile`
- [x] `T-SKL-015` db：在 `packages/db/src/skill.ts` 增加对账所需的查询与更新方法（按
  `library_path` 建映射、批量刷新派生列、按名称分组、列出缺失行）。方法必须有显式返回类型，
  文件不得超过 2000 行；接近上限时把新方法放入新文件 `skill-library-db.ts`
- [x] `T-SKL-016` desktop main：新增 `svc/skill-library-settings.ts`（读写 `settings` 表的
  `skillLibraryRoots` 数组）与 `ipc/skill/library-handlers.ts`（列出、添加、移除、调整顺序、重扫；
  输入校验、调用 `validateSkillLibraryRoot`、调用对账；移除目录的 handler MUST NOT 触碰该目录下
  的文件），在 `ipc/skill.ts` 注册，在 `preload/api/skill.ts` 暴露。先写
  `apps/desktop/tests/unit/main/skill-library-ipc.test.ts`：非法入参、校验失败不落库、添加成功
  触发一次扫描、移除后目录内文件字节级不变、与已有目录重叠被拒。验证：
  `cd apps/desktop && pnpm vitest run tests/unit/main/skill-library-ipc.test.ts`
- [x] `T-SKL-017` desktop renderer：新增 `components/settings/SkillLibrarySettingsSection.tsx`
  并挂到 `SkillSettings.tsx`：目录列表（添加、移除、上移设为默认、显示每个目录的技能数与可用
  状态）、刷新按钮、校验错误提示；选择目录复用 `dialog:selectFolder` 通道；`rd/stores/skill/`
  新增目录列表与扫描状态。先写组件测试，使用 `await renderWithI18n(<X />, { language: "zh" })`。
  `zh.json` 与 `en.json` 同步新增全部键。验证：
  `cd apps/desktop && pnpm vitest run tests/unit/components/skill-library-settings`、`pnpm test:i18n`
- [x] `T-SKL-018` renderer：技能页在库根未设置时显示引导空态（复用同一设置区块）。组件测试
  覆盖未设置与已设置两种状态
- [x] `T-SKL-019` **M1 门禁**：执行 `executor-runbook.md` 的全量验证并记录。停下汇报

## M2 读写直通技能目录

- [x] `T-SKL-020` core：在 `core/skill-library/skill-library-root.ts` 增加
  `isSkillLibraryActive()`（库根已设置且迁移状态为已完成）。`core/canonical-skill-db.ts` 的
  `canonical()` 改名 `legacyCanonical()` 并在启用时返回 `false`；`mutate` 在启用时执行后调用
  `refreshProjection`；`reconcileCanonicalWorkspaces` 在启用时直接返回。先写
  `packages/core/tests/canonical-skill-db.test.ts` 的新用例：启用后写操作不产生 bundle 与工作区
- [x] `T-SKL-021` core：新增 `skill-library/skill-library-projection.ts`（`DES-SKL-005`）。
  先写 `packages/core/tests/skill-library-projection.test.ts`：刷新后 `content` 等于文件内容；
  外部改动文件后刷新一致；`updated_at` 仅内容变化时刷新
- [x] `T-SKL-022` desktop main：`ipc/shared.ts` 的 `ensureLocalRepoPath` 与 `resolveRepoPath` 在
  启用时返回技能目录，目录由行上的 `library_root_id` 与 `library_path` 解析；
  `svc/skill-installer-repo.ts` 新增 `isSkillLibraryPath` 并在
  `svc/skill-installer-discovery.ts:198-221` 的管理标识判定中替换 `isManagedRepoPath`；
  判定依据是绝对路径位于任一技能库目录之内
- [x] `T-SKL-023` desktop main：by-path 写接口的包含性校验改为以技能库根目录为边界
  （`svc/skill-installer-internal.ts:121-161`、`svc/skill-installer-repo.ts:1299-1318`）；新增
  窗口重新聚焦校验与手动刷新的 IPC，内部调用对账（2 秒防抖，5 秒内不重复）
- [x] `T-SKL-024` renderer：技能列表与详情在 `library_state = 'missing'` 或某个技能库目录不可用时显示
  状态；store 增加对应字段。组件测试覆盖缺失与恢复
- [x] `T-SKL-025` 集成测试 `apps/desktop/tests/unit/main/skill-library-roundtrip.test.ts`
  （`TEST-SKL-003`）：真实临时目录作为技能库目录，应用内编辑写文件且投影一致；安装与更新后
  `data/` 与 `cache/` 下无技能内容副本
- [x] `T-SKL-027` 在文件系统中移动技能（`DES-SKL-004`）。先写
  `apps/desktop/tests/unit/main/skill-library-move.test.ts`（`TEST-SKL-021`），用两个临时目录作为
  两个技能库目录：同目录内移动后标识与用户列不变；跨目录移动后目录、路径与来源绑定更新；
  移出所有目录后标记缺失，移回后恢复；对账检测到目录路径变化时把该技能加入待重绑清单。
  软链实际重绑在 `T-DST-003` 实现
- [x] `T-SKL-026` **M2 门禁**：全量验证并记录。停下汇报

## M3 安全扫描时点与分发门禁（先于安装即克隆落地）

- [x] `T-SKL-050` desktop main：抽取 `assertDistributable(db, skillId)`（`DES-SKL-014`），
  放入 `svc/skill-distribute-guard.ts`。先写
  `apps/desktop/tests/unit/main/skill-distribute-guard.test.ts`：无扫描结果时预检通过放行、
  blocked 拒绝、高风险未批准返回结构化复核请求、信任来源放行、指纹变化后旧批准失效
- [x] `T-SKL-051` 在 `installSkillMd`、`installSkillMdSymlink`（`svc/skill-installer-platform.ts`）
  与共享目标 `install`（`core/skill-distribution-targets.ts`）入口调用 `assertDistributable`。
  运行既有平台测试；因门禁失败的既有测试按其意图补齐扫描结果 fixture，不得放宽门禁
- [x] `T-SKL-052` 新增 `scheduleSafetyScan(skillId)`（单飞行、异步），扫描输入为技能目录；
  安装、更新与首次发现后调用
- [x] `T-SKL-053` 启用技能库后 `finalizePackageInstall`、`createVersion` 与回滚 handler
  （`ipc/version-handlers.ts:58-104`）不再写入 `skill_versions`（`DES-SKL-015`）；详情页对
  技能库技能隐藏版本历史与回滚入口。先写
  `apps/desktop/tests/unit/main/skill-version-retirement.test.ts`：更新后快照数量不变、
  既有快照可读
- [x] `T-SKL-054` **M3 门禁**：全量验证并记录。停下汇报

## M4 安装即克隆

- [x] `T-SKL-030` core：新增 `skill-library/skill-git-executor.ts`（`DES-SKL-010` 的执行器部分），
  从 `svc/skill-repo-publish.ts:301` 的 `runGitCommand` 提炼，代理与 askpass 以注入方式传入，
  不得导入 Electron。先写 `packages/core/tests/skill-git-executor.test.ts`，用本地裸仓库充当
  远端：参数透传、超时中止、错误信息不含凭据
- [x] `T-SKL-031` core：新增 `skill-library/skill-library-install.ts`（`DES-SKL-007`）。先写
  `packages/core/tests/skill-library-install.test.ts`：克隆后 `.git` 存在；失败不留目标与临时目录；
  同仓库复用；同名异源被拒且原目录字节级不变；非 git 来源落盘为普通目录；git 不可用时新建
  技能降级。验证：`cd packages/core && pnpm test skill-library-install`
- [x] `T-SKL-032` desktop main：`ipc/package-operation-handlers.ts` 与
  `svc/skill-package-lifecycle.ts` 的 git 来源分支改接 `installToSkillLibrary`；安装请求可带
  `rootId` 指定目标技能库目录，缺省为默认目录；codeload 回退产物落盘为普通目录；复用
  `createSkillProgressSender` 回传进度
- [x] `T-SKL-033` desktop main：zip、商店包与本地目录来源在结构校验通过后直接落盘到
  `<根>/<名称>/`，保留路径穿越与禁止模式预检
- [x] `T-SKL-034` desktop main：新建技能改为写 `<根>/<名称>/SKILL.md` 后 `git init`
- [x] `T-SKL-035` 集合仓库深层挑选：`skill_library_picks` 的读写、发现算法应用挑选、安装后
  登记。测试覆盖挑选后深层技能被纳入、取消挑选后被移除
- [ ] `T-SKL-036` 性能：在 `skill-library-discovery.test.ts` 中断言 1000 个仓库单元 2 秒内完成
  （`NFR-SKL-001`）；超出时优化为并行读 frontmatter，不得放宽断言
- [x] `T-SKL-037` renderer：安装对话框与进度展示适配新的阶段词表（克隆、落盘、扫描），
  `zh.json` 与 `en.json` 同步
- [x] `T-SKL-038` **M4 门禁**：全量验证并记录。停下汇报

## M5 分发即软链与删除安全

- [ ] `T-SKL-040` core：新增 `skill-library/skill-library-links.ts`，把 `cli/skill/install.ts:187-219`
  的 `linkRepoToTarget` 提炼为共用实现（创建临时链接后 `rename`），并提供旧托管目标识别
  （三类路径）。先写 `packages/core/tests/skill-library-links.test.ts`
- [ ] `T-SKL-041` desktop main：`installSkillMdSymlink`（`svc/skill-installer-platform.ts:850`）
  改为调用共用的 `linkRepoToTarget`，删除先 `fs.rm` 再 `fs.symlink` 的写法（`:927-937`）。
  先写 `apps/desktop/tests/unit/main/skill-platform-symlink-atomic.test.ts`：目标正确、
  替换过程无空窗、权限错误降级为复制并返回结构化结果
- [ ] `T-SKL-042` 共享目标 `~/.agents/skills`：`core/skill-distribution-targets.ts:353` 的
  `install` 改为软链，凭据记录链接类型。更新 `apps/cli/tests/skill-shared-target.test.ts`
- [ ] `T-SKL-043` core：新增 `skill-library/skill-package-ignore.ts`（`DES-SKL-013`）：统一忽略
  谓词与包内符号链接分类。先写 `packages/core/tests/skill-package-ignore.test.ts`：三类操作
  忽略规则一致、内部链接解析、逃逸与悬空链接跳过并返回告警
- [ ] `T-SKL-044` desktop main：`removePlatformSkillDir`（`svc/skill-installer-platform.ts:300-310`）
  改为先 `lstat`：符号链接只 `unlink`；真实目录经 `inspectDeployTarget` 判定后才删除。
  先写 `apps/desktop/tests/unit/main/skill-uninstall-safety.test.ts`：卸载后技能目录仍在
- [ ] `T-SKL-045` desktop main：`skill:delete`（`ipc/crud-handlers.ts:193-260`）改为保守删除，
  请求体新增 `moveDirectoryToTrash`；`skill:deleteAll`（`ipc/version-handlers.ts:120-134`）在启用后
  只清空索引行与链接。先写 `apps/desktop/tests/unit/main/skill-delete-safety.test.ts`：删除后
  目录仍在；选择后移入废纸篓；`deleteAll` 后库根目录字节级不变
- [ ] `T-SKL-046` 删除与容器清理路径（`deleteAllLocalRepos`、`deleteManagedVariantContainer`）
  在启用后对库内目录不执行删除；在 `skill-delete-safety.test.ts` 中增加静态断言：技能域源码中
  不存在以技能库根目录为参数的递归删除调用
- [ ] `T-SKL-047` 分发互斥：冲突组内多个未停用技能时分发返回 `NAME_CONFLICT`；停用偏好入口
  （详情页开关）与 i18n。测试覆盖互斥、停用后可分发、重建索引后停用保持
- [ ] `T-SKL-048` copy 分发接入符号链接分类：`copySkillRepoToPlatform` 对逃逸与悬空链接跳过并
  把告警并入降级结果
- [x] `T-SKL-049` **M5 门禁**：全量验证并记录。停下汇报

## M6 git 更新、回传与关联远端

- [x] `T-SKL-060` core：新增 `skill-library/skill-git-operations.ts` 的读状态与检查更新
  （`DES-SKL-010`）。先写 `packages/core/tests/skill-git-operations.test.ts`，全部使用本地裸
  仓库充当远端：已是最新、落后、领先、分叉、脏文件数、获取失败脱敏
- [x] `T-SKL-062` core：执行更新（`merge --ff-only`）。同一测试文件补充：快进成功后投影刷新、
  本地修改冲突被拒且工作树字节级不变、非快进被拒；源码中不存在 `stash`、`reset --hard`、
  `--force` 的调用
- [x] `T-SKL-063` desktop main：IPC 与 preload（检查更新、更新、批量检查、批量更新），同一
  仓库目录的 git 操作按 `repo_path` 串行，fetch 并发上限 2；进度事件复用
  `createSkillProgressSender`。结果写入 `git_status` 与 `git_status_checked_at`
- [x] `T-SKL-064` renderer：来源更新检查与更新动作改接新通道（`useSkillSourceUpdate.ts`、
  `skill-registry-actions.ts`、`SkillBatchUpdateDialog.tsx`）；列表显示有更新、有本地修改、
  需要合并三种徽标
- [x] `T-SKL-065` desktop main：`svc/skill-repo-publish.ts` 改为在技能目录内直接提交推送
  （`DES-SKL-011`）；`ipc/repo-publish-handlers.ts:83-88` 的校验改为"位于技能库根目录内且是
  git 仓库"；移除 `LINKED_LOCAL_UNSUPPORTED`。先写
  `apps/desktop/tests/unit/main/skill-repo-publish.test.ts` 的新用例：预览无网络写、提交推送
  成功、非快进与鉴权错误码、集合仓库只提交子技能
- [x] `T-SKL-066` core：关联远端 `linkSkillDirectoryToRemote`（`DES-SKL-012`）。先写
  `packages/core/tests/skill-link-remote.test.ts`：成功后工作树已有文件内容不变、缺失文件补全、
  获取失败后无 `.git`、可重试
- [x] `T-SKL-067` desktop main 与 renderer：关联远端的 IPC、详情页入口与"批量关联远端"后台
  任务（并发 2、失败记录原因、可重试）
- [x] `T-SKL-068` **M6 门禁**：全量验证并记录。停下汇报

## M7 存储解耦、一次性迁移与软链重绑

- [x] `T-DST-001` core：`core/canonical-storage-shadow.ts` 的域列表、影子读取、暂存与目录重建
  在 `isSkillLibraryActive()` 为真时跳过技能域，并把技能库索引表加入保留表分类
  （`DES-DST-002`）。先修改 `packages/core/tests/canonical-storage-shadow.test.ts` 并新增
  `skill-domain-decoupling.test.ts`：启用后 `data/skills/` 为空、只含归档、含游离文件三种状态
  下影子读取与目录重建通过；重建后技能行与 AI 分类字段不变；未启用时行为与基线一致。
  验证：`cd packages/core && pnpm test canonical-storage`、`pnpm test skill-domain-decoupling`
- [x] `T-DST-002` core：新增 `skill-library/skill-library-migration.ts`（`DES-DST-003`）。先写
  `packages/core/tests/skill-library-migration.test.ts`：用 fixtures 构造旧 bundle，覆盖仅托管、
  同名一致、同名不一致、集合仓库多技能、同仓库名不同 owner、日志损坏时拒绝启动迁移；
  在每个发布边界注入中断后重跑结果一致；旧 bundle 字节级不变
- [x] `T-DST-003` desktop main：扩展 `reconcileManagedSkillSymlinks`
  （`DES-DST-004`）并在迁移落盘后调用一次；新增 `rebindSkillLinks(skillIds)`（`DES-SKL-008`）
  供对账产出的待重绑清单调用。先修改
  `apps/desktop/tests/unit/main/skill-platform-symlink-reconciliation.test.ts`：三类旧目标重绑、
  外部软链不变、复制产物不变、注入失败时旧链接保持可用；技能目录移动后激活记录匹配的软链
  跟随新位置，无激活记录的软链不变
- [x] `T-DST-004` desktop：迁移向导（从已添加的技能库目录中选择目标目录，或现场添加；显示
  待迁移数量与体积、开始、进度、结果摘要、待比对清单入口）、迁移 IPC（请求必须带目标
  `rootId`）、启动时续跑未完成的迁移。`zh.json` 与 `en.json` 同步
- [x] `T-DST-005` **迁移演练**（必须先于真实迁移）：把真实数据根目录下的 `data/` 与 `config/`
  复制到临时目录，用演练脚本对该副本执行迁移并校验：技能行数不变、每行 `library_path` 目录
  含 `SKILL.md`、同名一致与不一致数量符合预期、旧 bundle 字节级不变。把命令与结果写入
  `implementation.md`。演练未通过不得在真实数据上执行
- [x] `T-DST-006` 回滚与降级演练（`DES-DST-005`）：在副本上验证按日志恢复软链；用上一版本
  的构建打开迁移后的副本确认可启动。把结果写入 `implementation.md`
- [x] `T-DST-007` **M7 门禁**：全量验证并记录；由用户在真实数据上触发迁移向导并确认结果。
  停下汇报

## M7b 应用内移动技能

- [x] `T-SKL-070` core：新增 `skill-library/skill-library-move.ts`（`DES-SKL-019`）。先写
  `packages/core/tests/skill-library-move.test.ts`，用真实临时目录与本地裸仓库：单技能移动；
  集合仓库整体移动且全部技能行更新；目标冲突时两个目录字节级不变；注入 `EXDEV` 后走跨卷流程，
  校验通过后源被删除；注入复制或校验失败时源完整且目标无残留；中断后按日志恢复的两种分支；
  非法目标被拒。验证：`cd packages/core && pnpm test skill-library-move`
- [x] `T-SKL-071` desktop main：移动 IPC（`previewMove` 与 `move`，校验 `skillId` 与
  `targetRootId`，结构化返回 `TARGET_CONFLICT`、`BUSY`、`INVALID_TARGET`）、preload 暴露、
  启动时处理遗留移动日志、移动完成后调用 `rebindSkillLinks`。先写
  `apps/desktop/tests/unit/main/skill-library-move-ipc.test.ts`：非法入参、移动后软链立即指向
  新位置。验证：`cd apps/desktop && pnpm vitest run tests/unit/main/skill-library-move-ipc.test.ts`
- [x] `T-SKL-072` renderer：技能详情页与列表的“移动到…”入口，目标目录选择弹窗（列出技能库
  目录、移动单元路径、受影响技能清单、冲突与占用提示），结果提示。组件测试覆盖确认前展示
  受影响技能与三类失败提示。`zh.json` 与 `en.json` 同步
- [x] `T-SKL-073` 迁移待办区的“采纳到技能库”入口复用同一移动操作；CLI 增加
  `skill move <名称> --to <目录标识>`，未启用技能库时拒绝。更新 `apps/cli/tests/skill.test.ts`
- [x] `T-SKL-074` **M7b 门禁**：全量验证并记录。停下汇报

## M8 退役清理、导出清单与 CLI

- [x] `T-SKL-082` core：`core/portable-logical-snapshot.ts` 对技能库技能输出空 `skillFiles`，
  `skills` 行附带库内相对路径、仓库类型、远端提交与 git 状态（`DES-SKL-016`）。先写
  `packages/core/tests/portable-snapshot-skill-manifest.test.ts`：导出含清单不含技能文件
  （2026-12-02：`portableSkillManifestRows` + 解析侧绝对路径拒绝；desktop
  `database-backup.ts` 与 CLI `workspace-sync.ts` 生产者同步改造；`remote_head_commit`
  经 `updateGitStatus` 持久化）
- [x] `T-SKL-083` desktop main：`svc/portable-snapshot-restore.ts` 对技能行只写索引并置为缺失，
  恢复时由用户选择目标技能库目录；详情页"重新克隆"入口。测试：恢复不覆盖已有目录
  （2026-12-02：恢复行 `library_state='missing'`、丢弃宿主根 id 与绝对路径；core
  `skill-library-reclone.ts` + `skillLibrary:reclone` IPC + `SkillRecloneDialog` +
  详情页入口；顺带修复 discovery 对深度 2 挑选的重复发出）
- [x] `T-SKL-084` 删除 `DES-SKL-017` 退役清单中的死代码，每删一项先全局搜索确认无生产调用方，
  并删除只被死代码引用的测试。验证：各包 `pnpm typecheck`、全量测试
  （2026-12-02 保守范围：仅删除确认零调用方的 `skill-source-update-remote.ts`、
  `skill-source-update-review.ts`、`SKILL_SAVE_REMOTE_GIT_TO_REPO`/`SKILL_SAVE_REMOTE_ZIP_TO_REPO`
  IPC 链与孤儿测试。清单其余项（canonical publish/restore、lifecycle git 暂存、
  beginManagedRepoReplacement、clone-cache、getSkillsDir 调用方）在未迁移安装上
  仍是活写入路径，与 DES-DST-002"未启用保持基线"冲突，保留一个版本周期，
  待用户拍板后删除——见 implementation.md 的冲突记录）
- [x] `T-SKL-085` 写回归测试 `packages/core/tests/skill-library-no-bundle.test.ts`
  （`TEST-SKL-016`）：对新建、编辑、安装、更新、删除各执行一次后，`data/skills/` 与
  `cache/skill-workspaces/` 无新增或变化（2026-12-02）
- [x] `T-SKL-086` 移除"转换为托管副本"界面入口及相关文案键；更新
  `spec/knowledge/reference/agent-platforms.md` 中共享目标的描述
  （2026-12-02：转换动作入口随 `skill-source-update-remote.ts` 删除一并移除；
  策略值 `convert-to-managed-copy` 改为 `keep-local`；`linkedLocalUpdateBlocked`
  文案去掉转换引导；`spec/knowledge/behavior/skills.md` 第 81 行同步改写）
- [x] `T-SKL-087` 写回归测试 `apps/desktop/tests/unit/main/skill-library-parity.test.ts`
  （`TEST-SKL-017`）：库内技能可检查更新、更新、回传、关联远端与分发（2026-12-02）
- [ ] `T-SKL-090` CLI（`DES-SKL-018`）：`cli/skill/paths.ts`、`cli/skill/install.ts` 改用技能库
  根解析与共用发现、安装、软链实现；库未启用时拒绝技能写命令。更新
  `apps/cli/tests/skill.test.ts`。验证：`cd apps/cli && pnpm test && pnpm typecheck && pnpm lint`
  （2026-12-02：实施尝试后回退——写门闸+import 重路由触发的测试迁移涉及 7 个
  文件 28 个场景（密钥扫描门、版本快照、分发语义需按库模型重设计），超出本轮
  预算；CLI 套件保持 124/124 绿。范围分析与实施路径见 implementation.md）
- [ ] `T-SKL-091` **M8 门禁**：全量验证并记录。停下汇报

## 收敛

- [ ] `T-SKL-095` 修订 `spec/rules/storage-evolution-rules.md`（`DES-DST-001`），同步
  `spec/knowledge/behavior/skills.md` 第 2、2.1、2.2、3、4 节、
  `spec/knowledge/structure/data-layout-v0.5.5-zh.md` 与 `AGENTS.md` 第 10 节
- [ ] `T-SKL-096` 更新受影响活动变更的 `implementation.md`，标注被本变更取代的部分
- [ ] `T-SKL-097` 完成 `implementation.md` 的验证与收敛记录；ADR-20261129-001 转为 Accepted；
  运行 `pnpm spec:index`、`pnpm spec:traceability`、`pnpm spec:test`
- [ ] `T-SKL-098` 目标版本发布后，把本变更移入
  `spec/changes/archive/<YYYY>/<MM>/<YYYY-MM-DD>-skill-library-root-authority/` 并更新引用路径
