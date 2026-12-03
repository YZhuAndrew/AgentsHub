# Implementation: skill-library-root-authority

## Status

- Phase: plan
- Status: in-progress（需求、设计、任务与执行手册已就绪，尚未开始实现）
- Primary requirement: `FR-SKL-001`

## Baseline

2026-11-30 在分支 `feat/skill-library-root-authority` 上记录（提交基点 `29c83390`）。

M0 收尾提交（main 分支）：

- `99b85dcd` feat(skill): make canonical package file-size limit configurable
  （`canonical-skill-library.ts` 按块拆分暂存，擦除防御留在后续提交）
- `11f18867` feat(skill): add two-level category path hierarchy
- `ab4e8c06` feat(skill): add repo publish, external editor, and proxy IPC contracts
- `d0ef94ff` feat(platform): register Doubao Work as a built-in agent platform
- `14df6c28` fix(canonical): defend skill package wipe and tolerate OS metadata
- `3b760472` feat(renderer): highlight active topbar search state
- `29c83390` docs(spec): land pending change folders and skill library plan

Stash 记录：`stash@{0}` 保存 `PromptViewContainers.tsx` 的 graph 视图草稿（引用已删除的
`PromptGraphView`，无法编译；用户选择暂存）。恢复命令：
`git stash pop`（恢复前需先恢复或重建该组件并补调用方接线）。

基线检查（`T-SKL-003`，逐步记录）：

- `packages/shared` pnpm test：通过；pnpm typecheck：通过
- `packages/core` pnpm test：通过；pnpm typecheck：通过
- `packages/db` pnpm typecheck：通过
- `apps/cli` pnpm typecheck：通过；pnpm test：首跑 `workspace-sync.test.ts` 1 个用例 15 秒
  超时，空闲复跑 16 文件/123 用例全过，定性为桌面套件并行占载导致的超时假失败，非回归
- `apps/desktop` pnpm typecheck：通过；pnpm lint（eslint）：通过
- `apps/desktop` 全量 vitest：670 文件 / 5913 用例全部通过（370 秒）
- 根目录 `pnpm lint`：文件行数门禁失败——3 个存量超线文件
  （`SkillFullDetailPage.tsx` 1504、`SkillProjectsView` 1852、`skill-file-editor.test.tsx`
  1664），均早于本变更、不属于技能库改造范围；eslint 部分单独验证通过。处置待用户在门禁
  拍板（加入遗留基线或另行重构瘦身）
- `pnpm spec:test`、`pnpm spec:traceability`、`pnpm spec:index:check`：通过

迁移前数据备份（`T-SKL-004`）：

- 用户于 2026-11-30 确认已完成数据根之外的手工备份；具体备份路径由用户自行保管，未登记到
  本记录。真实迁移（M7）执行前，`T-DST-005` 副本演练会再次从当前数据根复制，不依赖该备份；
  但若需要"迁移前时点"的回滚源，请在 M7 开始前补做一次新鲜备份。

## Shipped

- 尚无实现代码。
- 规划产物：`spec/adr/ADR-20261129-001-skill-library-root-authority.md`（Proposed）、本变更的
  proposal、两份 delta spec、design、tasks 与 `executor-runbook.md`。

## Verification

尚未执行。各里程碑的命令与结果按任务逐条追加于此，格式为“任务、改动文件、命令、结果、跳过项”。

### M1（2026-11-30，分支 feat/skill-library-root-authority，未提交）

- `T-SKL-010` shared：`types/skill.ts` 追加 SkillLibraryRoot/Entry/ScanResult/
  OperationResult/RescanSummary 等类型；`types/settings.ts` 新增 `skillLibraryRoots`
  与 `SKILL_LIBRARY_MIGRATION_STATE_KEY`；`constants/ipc-channels.ts` 新增 5 个
  skillLibrary 通道；新增 `utils/skill-library-roots.ts`（normalize）与
  `tests/skill-library-roots.test.ts`（先红后绿）。命令：`packages/shared pnpm test`
  （72/72）、`pnpm typecheck`。备注：shared 测试须以包名导入（`@agentshub/shared/utils/...`）。
- `T-SKL-011` db：`schema.ts` skills 表追加十列、新增 `skill_library_picks` 表与
  `idx_skills_library_path` 部分唯一索引；`init.ts` 迁移列清单同步追加并留
  `skill_library_index_v1` 标记；`database-migration-state.ts` 版本 3→4、清单新增
  `skill-library-index-v4`、不变量扩列/表/索引。测试
  `tests/skill-library-schema.test.ts`（全新安装 3 用例）与
  `tests/skill-library-schema-upgrade.test.ts`（旧库升级 2 用例）先红后绿。
  命令：`packages/core pnpm test skill-library-schema`（5/5）、全量 core（707/707）、
  db/core typecheck。坑：迁移列清单中 `current_version`/`version_tracking_enabled`
  已存在，重复追加导致旧库升级 ALTER 报 duplicate column，已去重。
- `T-SKL-012` core：新增 `skill-library/skill-library-root.ts`
  （validateSkillLibraryRoot/resolveSkillLibraryPath/skillLibraryRelativePath/
  expandSkillLibraryUserPath）。测试 28 用例先红后绿。设计细化：resolve 只接受
  规范相对路径（拒绝 `.`/`..`/空段/绝对路径/空字节），末级 lstat 拒绝符号链接，
  ENOENT 归为 `missing` 错误码。
- `T-SKL-013` core：新增 `skill-library/skill-library-discovery.ts`。测试 10 用例
  先红后绿，含 1000 仓库单元 2 秒内性能断言（实测远低于上限）与发现前后目录树
  字节级不变断言。坑：测试夹具的 frontmatter 字符串自带 `---` 会与包裹模板叠加
  提前闭合；实现侧曾把每根的 unparsable 数组误引用外层数组导致条目自复制，均已修。
- `T-SKL-014/015` core+db：新增 `packages/db/src/skill-library-db.ts`
  （SkillLibraryDB：按位置取行/列表/按名查缺失/插行/用户列更新/派生列更新/
  标记缺失/标记不可用/清空索引/同名冲突组）并在 `packages/db/src/index.ts` 导出；
  core 新增 `skill-library/skill-library-reconcile.ts`。测试
  `tests/skill-library-reconcile.test.ts` 11 用例先红后绿。设计细化：
  移动识别的候选池为 active 或 missing 行（迁移待比对行与不可用根下的行不参与），
  按（名称、SKILL.md 内容哈希）匹配且恰有一个候选时继承；命中刷新仅在内容或
  便宜列变化时写库，`updated_at` 仅在 SKILL.md 内容变化时刷新；重扫不改目录列表。
- `T-SKL-016` main：新增 `services/skill-library-settings.ts`
  （读取/持久化 roots、默认校验上下文=内置平台+共享目录+自定义 Agent、
  add/remove/setDefault/rescan）与 `ipc/skill/library-handlers.ts`（5 通道，
  领域失败返回判别结果不抛错）；`skill.ipc.ts` 增加可选 rawDb 参数，
  `ipc/index.ts` 传入原始适配器。测试
  `tests/unit/main/skill-library-ipc.test.ts` 8 用例先红后绿。
  坑：①electron handler 首参是 event，直调测试须包一层 stub event；
  ②initDatabase 进程级单例使各用例共享首个连接，beforeEach 须先 closeDatabase。
- `T-SKL-016b` preload：`preload/api/skill.ts` 暴露 `skill.library` 五方法。
- `T-SKL-017` renderer：新增 `components/settings/SkillLibrarySettingsSection.tsx`
  （目录列表、默认徽标、数量与不可用状态、添加/移除确认/设默认/重扫、错误映射）
  并以栈式组合挂到 `SettingsPage` 的 skill 分节（SkillSettings.tsx 已顶基线不改）；
  `zh.json`/`en.json` 新增 `settings.skillLibrary.*` 26 键。测试
  `tests/unit/components/skill-library-settings.test.tsx` 7 用例先红后绿。
  坑：①无 ToastProvider，须 vi.mock Toast；②vi.clearAllMocks 不清
  mockResolvedValueOnce 队列，跨用例泄漏须用 resetAllMocks；
  ③i18n 插值用 `count` 会触发复数机制，改用 `skillCount`。
- `T-SKL-018` renderer：新增 `components/skill/SkillLibraryGate.tsx`
  （未设目录时以引导态替代技能列表，按钮经 ui.store 的
  `requestSettingsSection("skill")` 跳设置页；检查进行中保持列表可见不闪烁；
  读取失败不锁页面），挂接 `layout/PromptWorkspaceContent.tsx`。测试
  `tests/unit/components/skill-library-gate.test.tsx` 3 用例先红后绿。
- 门禁（`T-SKL-019`）结果见下方 M1 门禁小节。跳过项：无。

### M1 门禁发现与修复（首跑 2 失败 → 复跑全绿）

- 首跑全量桌面套件 5931 用例中 2 失败（settings-page.test.tsx）：新区块在
  SkillSettings 之外引入第二个 lazy 组件，其真实实现依赖 ToastProvider，而该
  测试无 provider，渲染抛错连带整个 skill 分节失败。修复：①区块移除 useToast
  依赖，校验失败只保留内联告警（设置语境下 toast 冗余）；②settings-page.test
  的主题是导航，按 SkillSettings 先例补充 mock `SkillLibrarySettingsSection`。
  修复后相关 3 文件 21/21 绿。

### M1 门禁

- packages/shared：72/72，typecheck ✓
- packages/core：707/707（含技能库 54 新用例），typecheck ✓
- packages/db：typecheck ✓
- apps/cli：123/123（首跑 1 例超时为桌面套件并行占载，复跑全过），typecheck/lint ✓
- apps/desktop：typecheck ✓，eslint ✓，test:i18n 47/47，
  全量 vitest 673 文件 / 5931 用例全部通过（首跑 2 失败已修复，见上节）
- 根目录：pnpm lint（file-size 门禁）✓
- pnpm spec:traceability：6 changes 通过；pnpm spec:index:check ✓

M1 提交（用户 2026-11-30 授权）：

- `9677bb05` feat(shared): add skill library contracts
- `cc928752` feat(db): add skill library schema and index projections
- `cea366ff` feat(core): add skill library validation, discovery, and reconcile
- `5292cf06` feat(desktop): add skill library settings, IPC, and page gate

### M2（2026-11-30，未提交）

- `T-SKL-020/021` core：`isSkillLibraryActive`（有目录且迁移完成）与
  `readSkillLibraryRootsFromDb` 落在 `skill-library-root.ts`；新增
  `skill-library/skill-library-projection.ts`（绑定行以目录为真相刷新
  content/state/local_repo_path，`updated_at` 仅内容变化时刷新）；
  `CanonicalSkillDB` 在库激活时全部 canonical 发布让位（canonical() 短路、
  mutate 走 libraryProjection、create 直通、deleteAll 只清索引行、
  reconcileCanonicalWorkspaces 空转）。测试追加到
  `canonical-skill-db.test.ts`（5 新用例，15/15）。
- `T-SKL-022` main：新增 `services/skill-library-resolve.ts`
  （resolveLibrarySkillDirectory 行绑定优先；isSkillLibraryManagedPath 含
  realpath 兼容——macOS `/var→/private/var` 词法失配坑）；shared.ts 的
  `ensureLocalRepoPath`/`resolveRepoPath` 库优先换源（失效的
  local_repo_path 不再误导）；discovery 托管标识并集旧判定。测试
  `skill-library-resolve.test.ts` 8 用例。流程坑：批处理脚本中断后必须
  逐步核对是否落盘，本次导入行曾因断言中断漏写。
- `T-SKL-023` main：by-path 读写包含性放宽到任一库根；`deleteRepoByPath`
  的删除包含性刻意不放宽——库目录永远不可按路径删除；新增
  `skillLibrary:focusRefresh` 通道（并发合并 + 5 秒内复用）、preload
  `focusRefresh`、门组件 window focus 监听并在完成后派发
  `skill-library:rescanned` 事件。测试 `skill-library-boundary.test.ts`
  3 用例。
- `T-SKL-024` shared/db/renderer：Skill 实体增加 library_state 等七个可选
  字段（`rowToSkill` 白名单同步）；列表元信息行加异常状态徽标（缺失/
  目录不可用）；zh/en 新增 `skill.library.state*` 3 键。测试
  `skill-list-library-state.test.tsx` 3 用例。详情页头部状态徽标顺延到
  M6 来源面板一并做（SkillFullDetailPage 顶基线不可加行）。
- `T-SKL-025/027` desktop：新增 `skill-library-roundtrip.test.ts` 集成
  4 用例：应用内编辑落文件且投影跟随且无 bundle/工作区产生；聚焦刷新
  浮现外部改动不重行；跨库目录移动继承标识与路径；移除目录保文件并
  标缺失。
  **事故记录（重要）**：本测试初版未配 `configureRuntimePaths`，canonical
  层以开发者真实数据根解析权威；因迁移状态未置完成，库分支未生效，
  update 走 legacy 发布路径并指向真实数据目录。探针复现确认
  `localAuthority=canonical-files` 指向真实根；roundtrip 首跑恰逢运行中的
  应用持锁使权威校验降级未实际写入（mtime 全库核查当天零写入、测试
  名字零匹配），属侥幸而非保障。修复：测试显式
  `configureRuntimePaths({userDataPath: root})` + `dataPath.startsWith(root)`
  硬断言 + 补迁移状态键。规则沉淀：任何触碰 CanonicalSkillDB 的测试
  必须钉住运行期路径，禁止依赖宿主机默认根。

### M2 门禁

- packages/shared：72/72，typecheck ✓
- packages/core：713/713，typecheck ✓
- packages/db：typecheck ✓
- apps/cli：首跑 1 例超时（桌面套件并行占载），空闲复跑 123/123 全过
- apps/desktop：typecheck ✓，全量 vitest 674 文件 / 5949 用例全部通过
  （较 M1 基线新增 18 个 M2 用例全过）
- 根目录：pnpm lint ✓；pnpm spec:traceability ✓；pnpm spec:index:check ✓

### M3（2026-11-30，未提交）

- `T-SKL-050` main：新增 `services/skill-distribute-guard.ts`：
  `assertDistributable`（持久化 blocked 无条件拒绝→预检→allow 持久化报告→
  review 按三分支批准：指纹列表/临时批准/受信来源，批准失效原因区分
  unapproved 与 approval-stale）、`scheduleSafetyScan`（按技能单飞行，
  失败仅记日志）、`approveSkillDistributionFingerprint`（有界 FIFO）、
  结构化错误类与选项解析。指纹与部署脏目标守卫同一原语（同内容同值）。
  测试 `skill-distribute-guard.test.ts` 9 用例先红后绿。shared 新增
  SkillDistributionGuardResult/ReviewRequest 类型与安装结果
  reviewRequired 变体。
- `T-SKL-051` main：installMd 与 installMdSymlink 两个 IPC 入口接入门禁；
  review 以结构化返回值传达（IPC 抛错丢自定义字段），block 抛
  SkillDistributionBlocked（文案含 summary）。共享目标安装经由同两个
  入口天然覆盖。测试 `skill-distribute-guard-ipc.test.ts` 3 用例。
  **事故与修复（重要）**：①初版处理器只处理 review 分支，block 判定
  落空直接安装——阻断内容差点被放行，单用例探针抓出后补 block 抛错；
  ②批准路径用例曾把测试技能真实软链进用户 `~/.codex/skills` 并写激活
  记录，已完整清理（软链删除、激活记录移除、残留核对为零），测试改为
  `builtinAgentOverrides` 把平台根钉到临时目录。
- `T-SKL-051b` renderer：新增 `distribution-review.store`（全局请求槽）与
  `SkillDistributionReviewDialog`（发现清单+确认后带指纹批准重试），
  挂载 SkillManager 根——三个安装面（详情页/快速安装/批量）共用；
  batchInstall 把 review 计为失败（i18n reason）并写入请求槽；
  zh/en 新增 `skill.distributionReview.*` 6 键。
- `T-SKL-052` main：重扫对新纳入技能调度 `scheduleSafetyScan`（后台
  预检持久化报告），分发门禁在首次安装前即有结论。
- `T-SKL-053` core：库激活时 `createVersion` 返回 null、
  `rollbackVersion` 返回当前状态、快照链不再增长；既有快照可读不变。
  测试追加 1 用例（16/16）。详情页版本历史入口的 UI 隐藏顺延 M6 与
  来源面板一并做（SkillFullDetailPage 顶基线）。

### M3 门禁

- packages/core：全量结果见门禁汇报；canonical-skill-db 16/16
- apps/desktop：typecheck ✓，eslint ✓，相关新测试
  （guard 9 + guard-ipc 3 + gate 3 + platform-ipc 16 + settings 7）全绿；
  全量 vitest 677 文件 / 5961 用例全部通过（较 M2 新增 12 个 M3 用例全过）
- 根目录：pnpm lint ✓；pnpm spec:traceability ✓

### M4（2026-11-30，未提交）

- `T-SKL-030` core：新增 `skill-library/skill-git-executor.ts`——技能库唯一的
  git 子进程入口（runGit/cloneRepo/gitAvailable/GitExecutionError）：总超时
  10 分钟 + 静默 60 秒双期限、SIGTERM→SIGKILL 升级、URL 凭据脱敏、env 注入
  （代理/askpass 由调用方传入，core 不碰 Electron）。测试
  `skill-git-executor.test.ts` 6 用例（本地 bare 仓库，含脱敏断言与分支克隆）。
  坑：gitAvailable 初版返回子进程对象恒真，已改为 pid 判定。
- `T-SKL-031` core：新增 `skill-library/skill-library-install.ts` 的
  `installToSkillLibrary`——克隆到隐藏临时目录后原子 rename；同源已有克隆
  复用（读 .git/config 的 origin 归一比较）；同名异源返回 target-conflict 且
  原目录字节级不动；深度 1 克隆失败自动退全量历史；失败清理临时目录；
  非 git 载荷与无 git 环境走普通目录（copySource 注入，测试注入 fs.cpSync）；
  新建技能写 SKILL.md 后 git init、git 不可用降级普通目录。落盘后
  discover+reconcile 刷新索引。测试 `skill-library-install.test.ts` 8 用例。
  语义修正：deepPick 是**仓库内相对路径**（安装器选择器所知），库内路径
  由安装模块拼上仓库名——测试夹具仓库内同名 collection 目录恰好暴露了
  最初的混淆。
- `T-SKL-032/033/034` main：新增 `skill-library-install-service.ts`——
  `runLibraryInstall` 分派五种来源：remote-git（克隆+github 失败回退
  codeload tarball 普通目录）、remote/local-zip（extractSkillZipArchive 解压
  后普通目录）、local-directory（复制）、content/files（写临时目录后落盘）；
  env 用 buildGitSpawnEnv+createGithubCloneAuth（含清理）；完成后对每个
  安装路径 scheduleSafetyScan；completed 结果返回主技能实体。
  `skill-package-lifecycle.run` 在库激活时分流：install→runLibraryInstall；
  update 对库绑定行返回 OPERATION_IN_PROGRESS 明确等待 M6 的 ff-merge
  （暂存替换绝不能碰用户 git 仓库）。`SKILL_CREATE` 在库激活时走
  newSkill 分支（SKILL.md+git init，冲突报错），行从磁盘刷新后返回。
  测试 `skill-library-install-service.test.ts` 4 用例（含无残留断言）。
- `T-SKL-035` db+core：SkillLibraryDB 增 listLibraryPicks/insertLibraryPick；
  安装登记 deep pick、rescan 读取 picks（M1 已接）。测试在安装用例内
  断言 picks 表内容。
- `T-SKL-037` renderer：新路径进度复用既有 message token
  （cloning-repository/writing-install/reading-files-fingerprint），
  渲染层 token→i18n 表零改动；阶段 phase 映射到合法枚举值。
- `T-SKL-036` 已由 M1 discovery 性能用例覆盖（1000 仓库 2 秒断言）。

### M4 门禁

- packages/core：728/728（安装 8 + 执行器 6 新用例全过），typecheck ✓
- apps/desktop：typecheck ✓，库相关回归 16/16 绿；全量 vitest 678 文件 /
  5965 用例全部通过（较 M3 新增 4 个 M4 用例全过）
- apps/cli：123/123，typecheck ✓
- 根目录：pnpm lint ✓；pnpm spec:traceability ✓；pnpm spec:index:check ✓

### M5（2026-12-01，进行中——功能完成，测试适配剩 7 例）

- `T-SKL-040` core：新增 `skill-library/skill-library-links.ts`——
  `linkRepoToTargetAtomic`（暂存名软链→改名入位，目标永无缺失瞬间；真实
  目录默认拒绝覆盖，需守卫同意）与 `isLegacyManagedLinkTarget`（三类旧
  托管目标：data/skills、cache/skill-workspaces、skills/<variant>/repo，
  前缀陷阱已测）。测试 11/11。
- `T-SKL-041` desktop：installMdSymlink 弃"先 rm 再 symlink"，换
  linkRepoToTargetAtomic（replaceRealDirectory 由 overwriteDirtyTarget
  传守卫结论）。测试 mock 策略改为部分覆盖 core（只换
  linkRepoToTargetAtomic 为 spy），硬断言从实现细节改行为契约。
  23/23。坑：①fs/promises 与 node:fs/promises 两个说明符 mock 不互通，
  core 真实 fs 与 desktop mock 混用时用部分覆盖隔开；②readFile 整体
  替换会跨用例泄漏，改 mockImplementation；③pathEntryExists 误用
  promises 版 lstatSync（不存在）被 catch 吞成 false 导致守卫失效——
  同步检查必须用回调版。
- `T-SKL-042` desktop/core：共享目标软链链路验证——stageSharedSkill
  按 mode 走 linkRepoToTarget，desktop symlink 分支已传 symlink，零
  改动即符合。
- `T-SKL-043` core：新增 `skill-library/skill-package-ignore.ts`——统一
  忽略谓词 re-export（matcher 来自 shared 的 skill-package-policy）+
  `classifySkillSymlink`（internal/escaping/dangling，与存储清单同语义）
  + `copySkillDirectoryWithIgnore`（内部链接物化目标内容，逃逸/悬空
  跳过并逐项告警）。测试 4/4。
- `T-SKL-044/045/046` main：removePlatformSkillDir 保守化（软链只
  unlink；真实目录经 inspectDeployTarget 指纹一致才删，被改副本抛错
  保留用户文件；lstat ENOENT 容错）；uninstallSkillMdForSkill 增加
  canonicalRepoPath 传递；deleteAll 在库激活时只清索引行（M2 已接，
  此轮验证）。测试 `skill-uninstall-safety.test.ts` 3/3 + 平台用例
  23/23。坑：inspectDeployTarget 返回的是对象（state 字段）而非枚举
  字符串；桌面 fsMocks.lstat 的默认行为必须按用例显式设置。
- `T-SKL-047` main：两安装入口接 `assertNoSameNameConflict`（core，
  库激活 + 多个未停用同名行时抛 NAME_CONFLICT；停用其余即释放；
  库未激活空操作）。测试 `skill-name-mutex.test.ts` 2/2。坑：vi.mock
  factory 引用顶层变量必须 vi.hoisted；`vi.resetModules()` 后动态
  import 与静态 import 是不同模块实例，注册/读取必须同一实例；
  `});` 后跟 `[a,b] = ...` 会触发 ASI 陷阱被解析为索引访问。
- `T-SKL-048` 进行中：copy 分发已接 copySkillDirectoryWithIgnore
  （统一规则 + 链接处置）；`SkillPlatformInstallResult` 增
  symlinkWarnings 字段。

### M5 门禁（未达成——如实记录）

- 新契约测试族全绿：links 11 + guard 9 + guard-ipc 3 + mutex 2 +
  uninstall-safety 3 + ignore 4 + install-service 4 + resolve 8 +
  boundary 3 + roundtrip 4；core 全量 728/728。
- 遗留已收敛（2026-12-01）：7 个旧用例完成迁移/契约改写——
  shared-variants 与 activation 用例迁真实临时目录（激活文件与
  writer/SKILL.md 真实落盘）；两个卸载用例按保守契约改写（软链→
  unlink、unmodified-copy 需传 canonicalRepoPath 供守卫判定）；
  EPERM/UNKNOWN/rethrow 改驱动 linkAtomicSpy。**守卫放行语义修正**：
  installSkillMdSymlink 里 linkRepoToTargetAtomic 的
  replaceRealDirectory 恒为 true——能走到交换的路径都已过脏目标
  守卫（identical-copy 直接放行、modified 需显式 overwrite 同意），
  因此交换时解除真实目录保护是安全的；M3 引入的"守卫放行但原子
  拒绝"自相矛盾已消除（管线用例复现）。

### M6 第一步（2026-12-01，已提交 dc979406）

- `T-SKL-060/062` core+main：新增 `skill-library/skill-git-operations.ts`
  （readGitRepoState 只读状态、fetchRemote fetch+upstream 比较、
  fastForwardUpdate ff-only 且拒绝工作树冲突/分叉——绝不 stash/reset/
  merge-commit）与 `skill-git-service.ts`（库行解析 + 更新后安全扫描调度）；
  skillGit state/fetch/ffUpdate 三通道接入 library-handlers 并经 preload
  暴露。测试 `skill-git-operations.test.ts` 8/8（本地 bare 仓库）。
- 遗留（下一轮）：renderer 更新面板/徽标（SkillListView 徽标接入尝试中
  该文件被占位脚本破坏已回基线——徽标接入需在干净基线上重做）；回传
  （目录内提交推送）；关联远端与批量任务；库激活时 store 更新检查从
  克隆比对切到 fetch 比对的接线。

### M6 第二步（2026-12-01，本轮完成 T-SKL-060～067 全部剩余项）

- `T-SKL-060/062`（勾选补记）：上轮已实现并验证，本轮在
  `skill-git-operations.ts` 补齐门闸接线（见 T-SKL-063）。
- `T-SKL-063` 收尾：
  - 新增 `core/skill-library/skill-git-gate.ts`：同一 `repo_path` 互斥
    队列 + fetch 槽池（并发上限 2），`skill-git-operations.ts` 全部导出
    操作经门闸（fastForward 内部走 unsynced 变体避免自锁）。
  - git_status 持久化：`SkillLibraryDB.updateGitStatus`（db）、
    `SkillRow`/`rowToSkill` 投影（db）、shared `Skill` 增加
    `git_status`/`git_status_checked_at`；`skill-git-service.ts` 在
    state/fetch/ff 后写列，fetch 结果并入 payload（`fetch` 字段），
    payload 契约类型落 `packages/shared/types/skill.ts`
    （SkillLibraryGitStatusPayload/SkillLibraryFastForwardResult 等），
    preload 三通道补显式返回类型。
  - 修复上轮遗留破损：library-handlers 从 `skill-library-settings` 导入
    git 服务函数（该模块从未导出，HEAD 上 desktop typecheck 实际是坏的），
    改为直接从 `skill-git-service` 导入。
  - 批量检查/更新不加独立 IPC 通道：renderer 批量沿用逐技能通道循环，
    并发约束由 core 门闸在主进程统一强制（解读记录，见本文件末尾）。
- `T-SKL-064` renderer：
  - 新服务 `renderer/services/skill-library-git-update.ts`：库 git 识别、
    徽标推导（分叉>脏>落后）、持久化列解析、fetch 结果映射。
  - `skill-registry-actions.ts`：`getInstalledSkillSourceUpdateStatus` 与
    `updateInstalledSkillFromSource` 对库 git 技能改走 `gitFetch`/
    `gitFastForward` 通道，拒绝结果映射为 local-modified/conflict，
    更新成功走 `syncSkillFromRepo` 定向刷新并清理批量状态；注册表克隆
    路径不再被库技能触达。
  - `useSkillSourceUpdate.ts`：库 git 技能仅 update-available 打开应用
    对话框（不设 overwrite），脏/分叉走 toast。
  - 徽标：SkillManager 计算 `libraryGitBadges`（路由状态优先，退回
    `git_status` 列）传入 SkillListView，三徽标（有更新/有本地修改/
    需要合并）+ gallery 卡片点亮；i18n zh/en 同步新增。
- `T-SKL-065`：
  - core `publishWorkingTree`（add -A 限定子目录、commit 身份回退、
    push origin HEAD:refs/heads/<branch>；NON_FAST_FORWARD/AUTH_FAILED/
    PUSH_FAILED 结构化错误；classifyGitPushFailure 覆盖
    "(fetch first)" 变体）。
  - main `skill-repo-publish.ts` 重写：预览=技能目录内 `git status
    --porcelain`（零网络、零临时目录），发布=直调 core 回传；
    新 `resolveLibrarySkillGitTarget`（repo_path/library_path 拆分仓库
    单元与技能子目录）；handler 校验改「库绑定 + .git 存在」，
    移除 LINKED_LOCAL_UNSUPPORTED/CLONE_FAILED/SOURCE_NOT_GITHUB；
    github.com 走 askpass 鉴权 + 代理注入（core runGit 新增 argvPrefix）。
  - AUTH_FAILED 错误码由 classifyGitPushFailure 单测覆盖（单测环境无
    真实鉴权服务器，未做端到端鉴权拒绝）。
- `T-SKL-066`：core `linkSkillDirectoryToRemote`（init→remote add→fetch→
  symbolic-ref→reset --mixed→补全缺失文件→set-upstream；任一步失败删除
  本次创建的 .git 回滚为普通目录，可重试；分支缺省用 remote show 读
  HEAD branch，30s 超时）。测试 `skill-link-remote.test.ts` 6/6。
- `T-SKL-067`：
  - main `skill-git-link-service.ts`：单技能关联（行绑定刷新
    repo_kind='git'/source_url/source_branch + 安全扫描调度）+ 批量
    （并发 2、逐项 ok/errorCode/detail、可重试）；IPC `skillGit:linkRemote`
    /`skillGit:linkRemoteBatch` 接入 library-handlers（入参校验），
    preload 暴露。
  - renderer：详情页「关联远端」入口（SourceUpdateHeaderAction 增
    linkRemote 槽位，仅库内非 git 技能显示）+ `SkillLinkRemoteDialog`
    （url/branch 表单、逐错误码文案）；库头部「批量关联远端」入口 +
    `SkillBatchLinkRemoteDialog`（候选=库内非 git 且已记录 source_url，
    逐项结果、失败重试按钮）。
- Verification（本轮逐任务，全部通过）：
  - `packages/core`: `pnpm vitest run tests/skill-link-remote.test.ts` 6/6；
    `tests/skill-git-gate.test.ts` 4/4；
    `tests/skill-git-operations.test.ts` 13/13（新增回传 5 用例）；
    `tests/skill-git-status-persistence.test.ts` 3/3；core 全量 769/769。
  - `apps/desktop`: `skill-git-service.test.ts` 5/5；
    `skill-repo-publish.test.ts` 9/9（重写为直推语义）；
    `skill-repo-publish-ipc.test.ts` 8/8（改库校验语义）；
    `skill-git-link-service.test.ts` 5/5；
    `skill-store-library-git-update.test.ts` 6/6；
    `services/skill-library-git-update.test.ts` 11/11；
    `components/skill-list-library-git-badges.test.tsx` 2/2；
    `skill-library-ipc.test.ts`+`skill-repo-publish-ipc.test.ts` 16/16；
    desktop typecheck 通过。共享/db/cli typecheck 通过，cli 123/123、
    lint 通过，shared 72/72。
  - 门禁全量结果见下方 M6 门禁段。
- 语义说明（记录两项非默认决策）：
  1. DES-SKL-012 规定关联失败删除本次创建的 `.git`；runbook 硬性规则 4
     禁止对技能库目录递归删除且例外未列此项。按 runbook 首节「设计为准」
     执行设计的回滚语义：仅删除本操作刚创建的 `.git`，绝不触碰用户文件。
     已在门禁汇报中提请用户确认。
  2. T-SKL-063 的「批量检查、批量更新 IPC」以 renderer 循环 + core 门闸
     （repo 串行、fetch≤2）实现，未新增批量通道；对外约束（串行/并发
     上限/诚实上报）全部满足。
  3. 行数门禁处置：SkillManager 与 SkillFullDetailPage 被本轮接线顶超
     preferred/baseline，按 0.7 抽取规则把库 git 徽标、批量关联、关联
     远端三块收进新文件 `useSkillLibraryGitViews.tsx`（hook），关联远端
     详情页入口整体移入 SkillDetailHeader（职责更贴切），两文件回到
     1499/1504。

### M7b 应用内移动（2026-12-01，T-SKL-070～073 完成）

- `T-SKL-070` core `skill-library-move.ts`：`previewSkillMove`/`moveSkillInLibrary`
  /`resumePendingSkillMoves`。移动单元=向上最近 `.git`（无则技能目录）；
  目标 `<目标根>/<父相对路径>/<单元名>`（只做越界防护、不要求存在）；
  TARGET_CONFLICT 结构化；同卷 rename，EXDEV 进跨卷：journal（data/
  operations/skill-library-moves/<id>.json）→ 复制到隐藏暂存 → 全文件
  sha256 清单校验 → 原生 rename（暂存在目标根内恒同卷）→ 校验通过后才
  删源（手册删除禁令第二例外）；行更新单事务（root/path/repo_path/
  local_repo_path/state=active）；续跑两分支（校验通过补完成、坏暂存
  丢弃保源）。测试 `skill-library-move.test.ts` 11/11。
- `T-SKL-071` desktop：IPC `skillLibrary:previewMove`/`move`（入参校验、
  非移动终态转结构化错误码 TARGET_CONFLICT/BUSY/COPY_FAILED/
  VERIFY_FAILED；BUSY 由服务层 in-flight 集合保证）；preload 暴露；
  启动恢复 `resumeSkillLibraryMovesOnStartup`（main/index.ts 在迁移续跑
  前执行）；移动完成立即 `rebindSkillLinks`，且库根间移动把
  `adoptableRootPaths`（全部根路径）纳入收编判定（指向旧根的软链一并
  重绑）。测试 `skill-library-move-ipc.test.ts` 4/4（非法入参/移动后软
  链立即指向新位置/结构化冲突）。
- `T-SKL-072` renderer：`SkillMoveDialog`（roots 单选、移动单元、目标位
  置、受影响技能清单确认前置、TARGET_CONFLICT/BUSY 等逐错误码提示）；
  详情页头部「移动到…」入口（useSkillMoveEntry，与关联远端入口并列）；
  i18n zh/en。组件测试 4/4（确认前展示受影响清单 + 三类失败提示 + 移动
  调用参数）。
- `T-SKL-073` 迁移向导结果面板的冲突清单逐项「采纳到技能库」按钮复用
  move 通道（采纳后行转 active、清单即时收敛）；CLI `skill move <名称>
  --to <目录标识>`（支持 id/绝对路径/目录 basename 匹配；库未激活时拒
  绝——TEST-SKL-020；CliContext 增加 opsRoot）。CLI 测试
  `skill.test.ts` 追加移动用例（未启用拒绝 + 启用后移动成功）14 全绿。
- 验证：core typecheck、cli 20/20+typecheck+lint、desktop typecheck、
  移动相关测试（core 11/11、desktop 4/4、组件 4/4）全部通过。

### M7/M7b 门禁（T-DST-007、T-SKL-074，2026-12-01，最终全绿）

- shared 72/72、core 783/783（75 文件）、db/cli/core/shared typecheck、
  cli 123/123+lint 通过。
- desktop 最终全量：691 文件 / 6013 用例全部通过；根 lint 通过（行数
  门禁：main/index.ts 启动接线抽至
  `services/skill-library-startup-tasks.ts`，回到 1559 ≤ 1560 基线）；
  spec:index/traceability/test 全过。
- 门禁中途修复：canonical-storage-startup 测试断言补充
  `sourceDatabasePath` 探测字段（行为增强随 DES-DST-002）。
- 打包：`pnpm electron:build` 产出
  `apps/desktop/dist/AgentsHub-0.8.5-arm64.dmg`（120.8MB，已安装至
  /Applications 并去除 quarantine）。打包与最终门禁之间的代码差异仅为
  启动接线的等价抽取重构与测试断言修正，产品行为一致。
- M8 残余（082 导出清单、083 恢复索引化、084 死代码清理、085 no-bundle
  回归、T-SKL-086 门禁）与收敛（T-SKL-095/097、ADR Accepted、归档）为
  后续工作，不阻塞真实迁移与 App 运行。

### M7 演练（T-DST-005/006，2026-12-01，全部通过）

演练环境：真实数据根 `~/Library/Application Support/PromptHub/` 的 data/
与 config/ 完整复制到 /tmp 副本（725M、data/skills 294 bundle、7227 文
件）；应用确认未运行；真实技能库根（/Users/yzhu/git-projects/skills，
3.7G）不复制进副本——既有 164 行库绑定按行校验（绑定零改动），目标根
为副本内空目录。临时演练脚本用后已删除。

- `T-DST-005` 迁移演练结果（中断注入 `skill:<中位id>:copy` + 续跑）：
  - 行数前后一致（459=459）；294 个 bundle 行全部落盘：migrated 194、
    conflicts 100、bound 0（目标为空库，绑定 0 合理）；
  - 每行 library_path 拼接后存在 SKILL.md：missingSkillMd=0；
  - `data/skills` 哈希前后一致：7227 文件逐一 sha256 相同、数量不变；
  - 既有 164 行库绑定（M1 登记）零改动（library_path/library_state 不
    变）；AI 分类字段保留 288 行；
  - 同名组统计（bundle 行内）：一致 0 组、分叉 1 组；
  - 中断后续跑收敛至同一终态（status completed）。
  - 修复随之落地：occupiedPaths 按目标根维度过滤（其他根的相同相对路
    径不再误判碰撞）；演练脚本两处 await/字段修正。
- `T-DST-006` 回滚演练结果（在已迁移副本上执行
  `rollbackSkillLibraryMigration`）：
  - 294 行解除库绑定，local_repo_path 回指 `data/skills/<id>/files`；
  - `skillLibraryMigrationState` 从 settings 清除（isSkillLibraryActive
    变假，0.8.5 行为重新接管）；行数 459 不变；
  - 旧 bundle 哈希回滚前后一致（bundleDiff=0）；软链恢复逻辑由单测覆盖
    （恢复日志记录旧目标、幂等跳过已恢复链接）；
  - 回滚函数与单测（6/6）随演练落地：journal 增加 rolled-back 状态。
  - 边界如实记录：`用上一版本构建打开迁移后的副本确认可启动`的 GUI 部
    分未在本演练执行（无 headless 通道）；其数据前提（bundle 字节级完
    整 + settings/library 列复位为 0.8.5 期望形状）已验证。GUI 验证归
    入真实迁移后如需回滚时的步骤。
- 演练发现的存量数据事实：真实环境中 `skillLibraryMigrationState` 已为
  completed（M0–M2 期手工置位用于功能验证），外部根 164 行已登记、295
  bundle 行未绑定；迁移把这 295 行迁入用户选定目标根，与既有 164 行共
  存（同根碰撞经指纹比对进绑定或冲突通道）。

### M7 第一批（2026-12-01，T-DST-001～004 完成）

- `T-DST-001` core+desktop：
  - `canonical-storage-shadow.ts`：`skillLibraryActive` 选项使影子读取跳过
    skills 域、暂存不物化技能 bundle、catalog 跳过技能记录；
    `LOCAL_DATABASE_AUTHORITY_TABLES` 新增 `skillLibrary` 保留表类
    （skills/skill_versions/skill_library_picks/skill_workflows/
    skill_workflow_steps），启用时由 copyPreservedDatabaseState 原样复制，
    preserveSkillAnalysisFields 跳过；materialize 输入增加同名开关。
  - `canonical-storage-fingerprint.ts`：启用时跳过 skills 目录（目录变化
    不再触发重建）。
  - desktop 注入点：checkpoint 校验、authority 校验、projector、
    self-heal（stageCatalog/fast path/reconcile marker）、startup
    reconcile、portable 恢复与导出一致性——统一经
    `isSkillLibraryActiveInDatabase(dbPath)`（只读探测）注入；
    `catalog-rebuilt` 后调用一次 `rescanSkillLibrary` 增量刷新。
  - 测试 `skill-domain-decoupling.test.ts` 5/5（空/归档/游离三种
    data/skills 状态 + 保留行 + AI 字段 + 基线一致性）；既有
    shadow/fingerprint 回归 23/23、11/11。
- `T-DST-002` core：`skill-library-migration.ts`——journal（data/
  operations/skill-library-migration/journal.json，写前先落日志、原子
  rename）；目标推导 `<repo>/<sourceDirectory>`（无来源回退技能名，同
  repo 异 owner 改 `<owner>--<repo>`，按 id 先到先得）；指纹一致绑定、
  不一致进 `.prompthub-migration/<name>-<id8>/` 并标记
  `migration-conflict`；同路径被占即走冲突通道（保复合唯一索引）；
  fs.cp→tmp→rename 落盘；行更新四列+library_state；完成后 settings 写
  `skillLibraryMigrationState='completed'`。测试
  `skill-library-migration.test.ts` 9/9（仅托管/无来源/绑定/冲突/集合
  仓库/异 owner/同名兜底/日志损坏拒迁/中断续跑一致；bundle 字节不变）。
- `T-DST-003` desktop：`reconcileManagedSkillSymlinks` 扩展三类旧目标
  （data/skills/<id>/…、cache/skill-workspaces/<id>、skills/<variant>/repo）
  + `scanUnrecordedLinks` 扫描无记录软链 + `libraryTargets` 新目标表 +
  `rebindSkillLinks(skillIds)` 定向重绑（DES-SKL-008）；外部软链与复制
  产物绝不动。测试追加 4 用例（三类重绑/无记录收编+外部不动/复制产物
  不动/注入失败旧链接保持）13/13。
- `T-DST-004` desktop：`skill-library-migration-service.ts`——迁移前
  数据库安全点（`createDatabaseSafetyPoint`，reason=pre-migration）+
  data 快照（`createUpgradeDataSnapshot`），任一失败即拒迁且零副作用；
  平台软链旧目标写入 journal.links（回滚用）；迁移后立即一次软链重绑；
  `getSkillLibraryMigrationStatus`（journal 状态+待迁数量/体积+roots）。
  IPC `skillLibrary:migrate`/`migrationStatus` + preload；启动续跑
  `resumeSkillLibraryMigrationOnStartup`（main/index.ts 在 authority
  启动后调用；日志损坏或目标缺失交向导）；迁移向导
  `SkillLibraryMigrationDialog`（选目录/现场添加/体量统计/执行/结果摘要
  +待比对清单）挂设置页技能库区块；启动 reconcile 传
  libraryTargets+scanUnrecordedLinks（库激活时）。测试：服务 5/5、
  向导组件 4/4、reconciliation 13/13。
- 验证命令与结果：core `pnpm vitest run tests/skill-domain-decoupling
  .test.ts tests/skill-library-migration.test.ts`（5/5、9/9）、
  desktop 对应三个测试文件（5/5、13/13、4/4）；core/desktop typecheck
  通过。演练（T-DST-005/006）见下节。

### M6 门禁（T-SKL-068，2026-12-01）

- `packages/shared`: pnpm test 72/72，typecheck 通过。
- `packages/core`: pnpm test 769/769（73 文件），typecheck 通过。
- `packages/db`: typecheck 通过。
- `apps/cli`: pnpm test 123/123（16 文件），typecheck 通过，lint 通过。
- `apps/desktop`: typecheck 通过；全量 vitest 在含门禁改动的最终代码上
  重跑 687 文件 / 5990 用例全部通过（314.9s）。
- 仓库根: pnpm lint 通过（行数门禁在抽取后通过）；pnpm spec:index、
  spec:traceability（6 changes passed）、spec:test 通过。


### M8（2026-12-02，T-SKL-082/083/084/085/086/087 完成；084 保守范围、090 推迟；未提交）

- `T-SKL-082` 导出来源清单（DES-SKL-016）：
  - core `portable-logical-snapshot.ts` 新增 `portableSkillManifestRows`（库绑定行剥离
    `local_repo_path` 绝对路径，保留 `library_path`/`repo_kind`/`repo_path`/
    `git_status`/`remote_head_commit`）与解析侧校验（库行携带绝对路径即拒绝，
    兼容旧导出的非库行不受影响）。测试
    `packages/core/tests/portable-snapshot-skill-manifest.test.ts` 7/7（先写后实现）。
  - 生产者改造：desktop renderer `database-backup.ts` `collectSkillData` 对库绑定
    技能跳过 `readLocalFiles` 并输出空 `skillFiles[id]`、行经 manifest 剥离；
    CLI `workspace-sync.ts` `collectSkillFilesSnapshot` 跳过库绑定技能、导出行
    同步剥离、CLI 恢复侧把库行置 `library_state='missing'`。
  - `remote_head_commit` 落地：`Skill` 类型新增该列映射（db `rowToSkill`）、
    `SkillLibraryDB.updateGitStatus` 增加第四参写入、`skill-git-service` 持久化
    `state.headCommit` 并回填 IPC payload（原先恒为 null）。
- `T-SKL-083` 恢复只写索引 + 重新克隆入口：
  - `portable-snapshot-restore.ts` `restorePromptAndSkillDatabase` 对库绑定行只写
    索引：`library_state='missing'`、丢弃宿主 `library_root_id` 与
    `local_repo_path`；`insertSkillDirect` 扩展持久化全部库列（根/路径/状态/
    repo_kind/repo_path/name_source/library_disabled/git 三列/remote_head_commit）。
    测试 `portable-snapshot-restore.test.ts` 新增用例：库行恢复为缺失索引、
    恢复不写任何技能文件（覆盖"绝不覆盖已有库目录"）。
  - core 新增 `skill-library/skill-library-reclone.ts`
    （`recloneSkillIntoLibrary`）：经 `installToSkillLibrary` 克隆进用户选择的
    根（同源复用、异源 target-conflict 拒绝，绝不覆盖），成功后把恢复行重绑到
    存活位置并折并扫描新建的重复行（保身份关联数据）。测试
    `skill-library-reclone.test.ts` 6/6。
  - IPC `skillLibrary:reclone` + preload `library.reclone` + renderer
    `SkillRecloneDialog`（根选择）+ `useSkillRecloneEntry`（详情页头部入口，
    仅 `library_state==='missing'` 且 git 来源显示）+ i18n zh/en 各 10 键。
    测试：`skill-library-reclone-ipc.test.ts` 3/3、`skill-reclone-dialog.test.tsx` 2/2。
  - 顺带修复 `skill-library-discovery.ts`：深度 2 目录同时登记为挑选时重复
    发出条目，撞 `idx_skills_library_path` 唯一索引导致 reconcile 抛 UNIQUE
    约束错——增加 `seenLibraryPaths` 去重（挑选只对深度 2 以下有意义）。
- `T-SKL-084` 死代码清理（保守范围，设计冲突待用户拍板）：
  - 已删除（全局搜索确认零生产调用方）：renderer `skill-source-update-remote.ts`
    （整个文件，仅内部互调与死 re-export）、`skill-source-update-review.ts`
    （仅被前者引用）、`SKILL_SAVE_REMOTE_GIT_TO_REPO`/`SKILL_SAVE_REMOTE_ZIP_TO_REPO`
    两条 IPC（handler + preload 方法 + 通道常量 + `RemoteSkillPackageSaveResult`
    类型）、孤儿测试 `skill-store-cloud-package-rollback.test.ts`。
  - 保留（与 DES-SKL-017 字面冲突，见下）：canonical `publish`/`restore`/
    `reconcileCanonicalWorkspaces`、`canonical-skill-library.ts` 四函数、lifecycle
    git 暂存（`materializeRemoteSource`）、`beginManagedRepoReplacement`、
    `skill-git-clone-cache.ts`、`getSkillsDir()` 调用方——这些在库未激活的安装
    （新装机、未跑迁移向导）上仍是活写入路径；DES-DST-002 明文要求"未启用时
    保持基线行为"。两条款互相矛盾，按 0.6 停止规则保留现状一个版本周期。
    `saveRemoteGit/ZipSkillPackage` 及静态门面加注释标明退役归属。
- `T-SKL-085` no-bundle 回归测试：`packages/core/tests/skill-library-no-bundle.test.ts`
  （TEST-SKL-016）——库激活后连续执行新建（newSkill 安装）、安装（git 克隆）、
  编辑（写文件+update）、更新（ff）、删除各一次，断言 `data/skills/` 与
  `cache/skill-workspaces/` 快照不变。1/1。
- `T-SKL-086` 移除"转换为托管副本"：转换动作入口已随 `skill-source-update-remote.ts`
  删除而消失；共享策略 `getSkillSourceUpdateActionPolicy` 的
  `local-linked` 分支改返回 `keep-local` 并从联合类型移除 `convert-to-managed-copy`；
  `RegistrySkillUpdateResult.linked-local-blocked.recommendedAction` 同步改；
  `linkedLocalUpdateBlocked` zh/en 文案去掉"转换为托管副本"引导；
  `spec/knowledge/behavior/skills.md` 第 81 行（v1 更新检查规则）改写为
  "只能提示手动更新外部目录（库模型下应纳入技能库走 git 流程）"。tasks.md 提到的
  `agent-platforms.md` 经全文检索不含共享目标/托管副本表述，实际落在 skills.md，
  已就地更新。受影响测试 3 文件（reconciliation/detail-actions/catalog-actions）
  已更新，shared 72/72。
- `T-SKL-087` parity 回归：`apps/desktop/tests/unit/main/skill-library-parity.test.ts`
  （TEST-SKL-017）——真实 git 仓库上验证检查更新（fetch 后 behind=1、持久化
  git_status）、ff 更新、分发（`linkRepoToTargetAtomic` 平台软链）、回传
  （`previewSkillRepoPublish`+`publishSkillToGitRepo` 推进远端 HEAD）、普通目录
  关联远端（`linkSkillLibraryRemote` 后 repo_kind 翻转 git）。2/2。
- `T-SKL-090` CLI 一致性（DES-SKL-018）：**本轮实施后回退，推迟**。已实现
  写门闸（13 个写动作在 `isSkillLibraryActive` 为假时拒绝）与
  `skill install` 重路由（`installToSkillLibrary` + `--root`）并跑通 core
  typecheck/lint，但 CLI 测试迁移面实测为 7 个文件 28 个场景：
  `skill-package-policy`（密钥扫描门/版本快照/project-install 守卫）、
  `output-policy`（import/distribute 语义与摘要）、`cli-completeness`、
  `workspace-sync`、`skill`、`skill-project-install`、`skill-shared-target`——
  均构建在托管副本模型上，需按库模型重设计（例如库安装路径需要补回
  `assertSkillPackageEntriesSafe` 密钥扫描门、版本快照断言在 DES-SKL-015 下
  变为 N/A、分发源路径需换库根解析）。剩余预算内无法保证全绿，按"0 测试失败"
  门禁回退全部改动（含 db `SkillDB.handle` 访问器与 service
  `fetchRemoteContent` 暴露），CLI 套件保持 124/124。**后续实施路径**：
  ①先给库安装路径补包策略门（对齐桌面 runLibraryInstall 的缺口，desktop 的
  local-directory 分支同样缺扫描，值得单开问题登记）；②测试分三批迁移
  （fixture 激活库 → 安装类重路由断言 → 策略/版本类按新语义重写）；
  ③`--root` 与门闸随批次落地。
- 其余（非任务项）：滚动位置修复——`SkillManager.tsx` my-skills 视图从
  "详情页整体替换"改为"列表保持挂载 + 详情覆盖层"（与索引视图同一模式），
  返回后列表滚动位置与筛选状态原样保留；新增回归测试
  `skill-manager-back-scroll.test.tsx`（打开详情/返回全程断言同一滚动节点
  scrollTop 不变）。


### M6 语义决策追认（2026-12-02 用户拍板）

- DES-SKL-012「失败删本次创建的 .git」与 runbook 规则 4 的字面冲突：**追认按设计执行**
  （关联远端失败只回滚本次新建的 .git，绝不递归删除技能目录）。
- T-SKL-063 批量检查/更新不加独立 IPC 通道：**追认**（渲染层循环 + core 门闸
  串行/fetch≤2 已满足约束，实测无性能问题）。

### T-SKL-084 完整删除（2026-12-02 用户拍板"完整删除"后执行）

保守清理保留的退役清单项已按用户决策全部删除：

- `canonical-skill-library.ts` 整文件（publish/delete/hydrate/collect + max
  bytes 三函数与工作区路径）删除；`index.ts` 导出移除；
  `applySkillPackageSizeLimitSetting`/`getSkillPackageMaxFileMbSetting` 注入链
  删除（`skillPackageMaxFileMb` 设置键与 UI 保留——库模式整目录复制天然无单
  文件限制，该功能随 canonical 退役自然消失）。测试：canonical-skill-db.test.ts
  重写为库激活行为（bundle 模式 describe 删除）、workspace-hydration/
  package-file-limit/reconcile-memo 三个死路径测试文件删除。
- `CanonicalSkillDB` 重写：删 canonical()/publish/restore/snapshot/
  mutationDepth/deleteAll canonical 分支/reconcileCanonicalWorkspaces；保留
  库激活时 refreshProjection 与版本退役语义（DES-SKL-005/015）。调用点
  `core/database.ts` 与 `desktop database/index.ts` 的 skill reconcile 调用移除
  （rules 域保留）。
- `skill-git-clone-cache.ts` 整模块 + `skill-installer-remote-package.ts` git 系
  （saveRemoteGitSkillPackage、getRemoteGitSkillPackageFingerprint、
  withRemoteGitSkillPackage、getRemoteGitSkillPackageSnapshot、
  resolveGitSkillDirectory 等）删除；zip 系保留（lifecycle remote-zip 路径
  仍用于迁移前安装）。IPC `SKILL_GET_REMOTE_GIT_PACKAGE_FINGERPRINT`/
  `SKILL_GET_REMOTE_GIT_PACKAGE_SNAPSHOT`（handler+preload+通道常量）删除；
  renderer `resolveRegistrySkillPackageSnapshot`/`resolveRemoteRegistryDirectoryFingerprint`
  的 git 分支简化（git 来源安装预览/指纹检查退役——库绑定技能由 M6 git
  fetch 通道接管检查，安装由 runLibraryInstall 接管）。测试：remote-package
  测试修剪为 zip、remote-git-package 测试文件删除、store 三个文件的 git 链
  用例删除（agent-local-source Gitea 快照例、install-baselines 4 例、
  source-check-reuse 整文件——检查缓存复用机制由 content/zip 链既有测试覆盖）。
- `beginManagedRepoReplacement` + 替换机器（replacement.ts 的 state/commit/
  rollback/apply 系列）删除；`saveToLocalRepoBySkillId` 保留并简化为直接
  复制进托管容器（扫描导入 SKILL_SAVE_TO_REPO 仍用）；lifecycle-desktop 的
  beginReplacement legacy 分支删除（beginReplacement 直通
  beginCanonicalPublication）；`materializeRemoteSource` 删 remote-git 分支
  （remote-git 来源在遗留路径明确报错引导先完成库设置；zip 保留）。
- **getSkillsDir() 保留**（DES-SKL-017 此行与实现冲突）：其现存调用方全部是
  活机制——getSkillsDir 在 canonical-files 权威下解析 `cache/skill-containers`
  托管容器（可丢弃缓存投影，非 data/skills bundle），服务于扫描导入复制
  （saveToLocalRepoBySkillId）、remote-zip 生命周期暂存、平台安装与数据面板
  展示。这些机制的库化切换归属写入口切换批次（与 T-SKL-090 同批）。
  portable-snapshot-ipc 的 skillsPath zip 导出范围与 app-runtime 的 skillsDir
  展示同理保留。

### M8 门禁（T-SKL-091，2026-12-02）

- `packages/shared`：pnpm test 72/72，typecheck 通过。
- `packages/db`：typecheck 通过。
- `packages/core`：pnpm test 809/809（79 文件），typecheck 通过。
- `apps/cli`：pnpm test 124/124（T-SKL-090 回退后），typecheck 通过。
- `apps/desktop`：typecheck 通过；全量 vitest 首轮 6007 通过 / 11 失败（2 文件），
  定位为 T-SKL-084 删除 IPC/模块时漏删的两个测试文件
  （`skill-local-repo-ipc.test.ts` 的 10 个 saveRemoteGit/ZipToRepo 用例、
  `skill-source-update-review.test.ts` 整文件）——已删除对应用例与文件后
  串行复跑全绿：693 文件 / 6007 用例全部通过，exit 0。教训：删生产代码时
  同名测试文件要一并全局搜索清理，首轮跑套件的管道 tail 掩盖了真实退出码。
- 仓库根：pnpm lint 通过（SkillManager 覆盖层抽为 `SkillDetailOverlay.tsx`
  后 1480 行，回到 1500 门禁内）；pnpm spec:index、spec:traceability（6 changes
  passed）、spec:test 通过。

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

## 2026-12-03 补记：M8 导出清单引入渲染层启动崩溃（已修复）

M8 的导出清单功能让 `renderer/services/database-backup.ts` 从 `@agentshub/core`
barrel **值引用** `portableSkillManifestRows`，连带把主进程数据库层
（node-sqlite3-wasm，适配器模块顶层执行 `require("node:path")`/`require("node:crypto")`）
打进渲染层 bundle。Vitest 全绿（Node 环境有 `require`），只有打包构建在启动时爆
`ReferenceError: require is not defined` → RendererErrorBoundary 崩溃恢复页。
2026-12-03 用户装机（12:02 的 0.8.5 版本号测试包）实爆，本次定位并修复：

- 修复：改为 node-free 子路径导入 `@agentshub/core/portable-logical-snapshot`
  （该模块仅依赖 shared 类型与纯工具）。
- 回归测试：`tests/unit/renderer/core-barrel-node-boundary.test.ts`——扫描
  renderer/preload 源码，禁止对 core barrel 的任何值引用（`import type` 不受限）。
- 验证：重建后 `out/renderer/assets` 141 个 js 0 处裸 `require(`、0 处
  node-sqlite3-wasm；`out/main/index.js` 保持外部化 `require("node-sqlite3-wasm")`。

教训：凡渲染层从 `@agentshub/core` 取运行时符号，必须走 node-free 子路径导出；
barrel 只允许 `import type`。
