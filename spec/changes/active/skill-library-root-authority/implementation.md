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
