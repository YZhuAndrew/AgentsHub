# Design: skill-library-root-authority

<!-- traceability: enforced -->

路径约定：`core/` = `packages/core/src/`，`db/` = `packages/db/src/`，`shared/` = `packages/shared/`，
`main/` = `apps/desktop/src/main/`，`svc/` = `main/services/`，`ipc/` = `main/ipc/skill/`，
`rd/` = `apps/desktop/src/renderer/`，`cli/` = `core/cli/`。行号以 2026-11-29 的工作区为准。

## 技能域设计

### `DES-SKL-001`: 总体架构与模块边界

技能内容退出 `data/` 权威树。技能库目录由用户设置，可以是一个或多个；下文中的“技能库根目录”与 `<根>` 均指任一已设置的技能库目录。目录下的技能目录是唯一的内容副本。
SQLite `skills` 表从权威降为派生索引。

新增 `core/skill-library/` 目录，按职责拆分：

| 文件 | 职责 |
| --- | --- |
| `skill-library-root.ts` | 技能库目录列表的读取、校验与排序；按目录标识解析相对路径 |
| `skill-library-discovery.ts` | 扫描发现技能，只读 frontmatter 开头 |
| `skill-library-reconcile.ts` | 扫描结果与索引对账，保留用户列 |
| `skill-library-projection.ts` | 从技能目录刷新单行的派生列 |
| `skill-library-install.ts` | 安装即克隆：目标推导、临时目录、原子落盘 |
| `skill-git-executor.ts` | 统一 git 子进程执行器，桌面端与 CLI 共用 |
| `skill-git-operations.ts` | 状态读取、fetch、快进、提交推送、关联远端 |
| `skill-library-links.ts` | 原子创建符号链接、替换、识别旧托管目标 |
| `skill-library-move.ts` | 应用内移动：移动单元判定、跨卷流程、移动日志与恢复 |
| `skill-library-migration.ts` | 一次性迁移编排与日志 |
| `skill-package-ignore.ts` | 统一忽略谓词与包内符号链接分类 |

依赖方向：`shared` 提供类型、IPC 通道与设置常量；`db` 提供增量列与查询方法；`core` 拥有全部
业务规则；`main` 只做进程、对话框与 IPC 编排；`rd` 只做展示；`cli` 复用 `core`。

启用条件由 `isSkillLibraryActive()` 单点判定：至少一个技能库目录已设置，且迁移状态为已完成。启用前
系统按旧模型运行，启用后只有新路径生效。

### `DES-SKL-002`: 技能库目录的存储与校验

设置键 `skillLibraryRoots` 存入 SQLite `settings` 表，值为 JSON 数组，每项是
`{ id, path, label?, addedAt }`。`id` 在添加时生成（`lib_` 加 10 位小写 base36 随机串），与路径
无绑定。该键与 `builtinAgentOverrides`（`svc/skill-installer-utils.ts:699-757`）同通道，桌面端
与 CLI 都能读。数组第一项是默认目录。

`core/skill-library/skill-library-root.ts` 导出：

- `validateSkillLibraryRoot(candidate, existingRoots, context)`：拒绝相对路径、`..` 片段、
  空字节、不存在的路径、非目录、不可写目录、位于 AgentsHub 数据根目录之内的路径、与任一
  平台技能目录相同或互为祖先的路径，以及与已有技能库目录相同或互为祖先的路径。技能库目录
  允许是非空的用户目录，因此 MUST NOT 复用数据根目录的校验
  （`svc/data-path-change-ipc.ts:239-256` 会拒绝非空目录）。
- `resolveSkillLibraryPath(root, relativePath)`：把索引中的相对路径解析为绝对路径。解析结果按
  路径段比较必须位于该目录之内；对最后一级执行 `lstat`，是符号链接则拒绝。
- `skillLibraryRelativePath(root, absolutePath)`：反向计算，输出以 `/` 分隔的相对路径。
- `isSkillLibraryPath(absolutePath)`：判定绝对路径位于任一技能库目录之内。

技能库目录从列表移除时不触碰其下任何文件，该目录下的技能由对账标记为缺失。再次添加同一路径
得到新的 `id`，其下的技能按 `DES-SKL-004` 的移动识别恢复原有索引行与用户列。

某个技能库目录不可用（卷未挂载、不可读）时，`discoverSkillLibrary` 对该目录返回空结果并附带
`rootUnavailable` 标记，其他目录照常发现，不抛错。

### `DES-SKL-003`: 发现算法

`discoverSkillLibrary(roots, picks)` 对每个技能库目录执行下列步骤，发现结果带 `rootId`：

1. `readdir(<目录>)`。跳过以 `.` 开头的条目、命中内置忽略规则的条目、非目录条目与符号链接；
   后两类记入未识别清单。
2. 对每个仓库单元检查 `<仓库>/SKILL.md`。
3. `readdir(<仓库>)`，对每个非隐藏、非忽略、非符号链接的子目录检查 `<子目录>/SKILL.md`。
4. 应用挑选表 `picks` 中登记的深层路径。挑选表以
   `(library_root_id, 仓库相对路径, 技能相对路径)` 为键。
5. 每个 `SKILL.md` 只读取前 8 KiB 解析 frontmatter。`name` 缺失或不符合
   `/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/` 时回退目录名并标记 `nameSource: "directory"`。
6. 读取 `<仓库>/.git/config` 的 `remote.origin.url` 与 `<仓库>/.git/HEAD` 得到来源地址与当前
   分支，不启动子进程。
7. 按 `(rootId, libraryPath)` 排序输出。frontmatter 无法解析的目录进入无法解析清单。

以 `SKILL.md` 的 `mtimeMs` 与 `size` 作为键缓存解析结果。窗口重新聚焦触发的校验使用同一
函数并做 2 秒防抖，距上次扫描不足 5 秒则跳过。

### `DES-SKL-004`: 索引对账

`reconcileSkillLibraryIndex(db, discovered)` 在单个事务内执行：

1. 以 `(library_root_id, library_path)` 为键建立现有行映射。
2. 命中：只刷新派生列 `name`、`description`、`version`、`author`、`content`、`icon_url`、
   `icon_emoji`、`name_source`、`repo_kind`、`repo_path`、`source_url`、`source_branch`、
   `directory_fingerprint`、`local_repo_path`（技能目录绝对路径）。`updated_at` 仅在 `SKILL.md`
   内容哈希变化时刷新。
3. 未命中且存在 `library_state = 'missing'` 的行，其 `name` 与 `SKILL.md` 内容哈希与新发现
   一致：视为目录移动。先在同一目录的缺失行中匹配，再在其他目录的缺失行中匹配。恰有一个
   候选时把该行的 `library_root_id` 与 `library_path` 改为新值，`library_state` 置回
   `'active'`，保留全部列。存在多个候选时不继承，按第 4 步插入新行并记录诊断。
4. 其余未命中：插入新行，`id` 为新的 UUID。
5. 仅数据库有的行：`library_state` 置为 `'missing'`，行与用户列保留。`library_path` 位于
   `.prompthub-migration/` 之下的行保持 `'migration-conflict'`，不置为缺失，直到用户处理待办区。
6. 目录或路径发生变化、或 `local_repo_path` 与实际目录不一致的技能进入待重绑清单，由启动、
   聚焦与刷新流程调用 `rebindSkillLinks`（`DES-SKL-008`）。

用户列清单（对账 MUST NOT 改写）：`tags`、`is_favorite`、`registry_slug`、`category`、
`original_tags`、`safety_level`、`safety_score`、`safety_report`、`safety_scanned_at`、
`ai_categories`、`ai_analysis_summary`、`ai_analyzed_at`、`ai_analysis_content_hash`、
`library_disabled`、`source_id`、`installed_*`。

同名冲突组由查询时按 `name` 分组得出，不单独建表。对账在每个名称出现多个未停用行时把
`library_state` 保持 `'active'`，分发互斥在分发入口判定。

### `DES-SKL-005`: 写入路径切换

所有技能写操作汇合于 `CanonicalSkillDB`（`core/canonical-skill-db.ts`，223 行）的 `mutate`、
`create` 与 `finalizePackageInstall`。切换方式：

- `canonical()` 改为 `legacyCanonical()`，在 `isSkillLibraryActive()` 为真时返回 `false`，使
  基类方法直接写入 SQLite。
- 新增 `refreshProjection(id)`：写操作完成后调用 `core/skill-library/skill-library-projection.ts`
  的 `refreshSkillProjection(db, id)`，从技能目录重读 frontmatter 与正文并刷新派生列。
- `mutate` 在启用技能库时执行 `mutation()` 后调用 `refreshProjection`，不调用 `publish`。
- `reconcileCanonicalWorkspaces`（`core/canonical-skill-db.ts:206-222`）在启用时直接返回。

`content` 列保存 `SKILL.md` 正文，始终等于文件内容投影。任何只写 `content` 而不写文件的
路径都是缺陷，由测试 `TEST-SKL-003` 守住。

### `DES-SKL-006`: 目录解析入口

桌面端所有"技能目录在哪"的解析收敛到两个既有函数：`ensureLocalRepoPath` 与 `resolveRepoPath`
（`ipc/shared.ts:55-104`、`:173`）。它们对非托管路径已直接返回 `local_repo_path`
（存在时），因此换源只需让 `local_repo_path` 在对账时等于技能目录绝对路径，并把
`isManagedRepoPath`（`svc/skill-installer-repo.ts:472-481`）替换为 `isSkillLibraryPath`，
后者判定路径是否位于技能库根目录之内。

by-path 写接口的包含性校验（`svc/skill-installer-internal.ts:121-161`、
`svc/skill-installer-repo.ts:1299-1318`）改为以技能库根目录为边界。

外部改动的同步入口：启动后首次扫描、窗口重新聚焦校验、手动刷新，三者都调用对账。

### `DES-SKL-007`: 安装即克隆

`core/skill-library/skill-library-install.ts` 的 `installToSkillLibrary(input)`。目标技能库目录由
请求的 `rootId` 决定，缺省为默认目录。下文的 `<根>` 指该目录；临时目录必须与它在同一目录下，
`rename` 才是原子的。

1. 推导目标：`repoName` 取来源 URL 的 `owner/repo` 中的 `repo`；无 git 来源时取技能名；
   非法字符替换为 `-`；与已有条目仅大小写不同时追加 `--<来源哈希前 6 位>`。
2. `<根>/<repoName>` 已存在且 `.git/config` 的 `remote.origin.url` 与来源一致：复用，不克隆。
3. 已存在但远端不一致或不是 git 仓库：拒绝，返回 `TARGET_CONFLICT`，不修改已有目录。
4. 克隆到 `<根>/.<repoName>.clone-<随机后缀>`，成功后 `rename` 到目标。隐藏名使发现规则在
   克隆期间跳过它。失败时删除临时目录。
5. 触发对账；登记集合仓库的深层挑选；写入来源绑定列（`source_id` 沿用 `buildSkillSourceId`）。

复用 `gitClone`（`svc/skill-installer-utils.ts:400-410`，含 askpass、代理、双期限超时）与
`cloneGitRepoWithCodeloadFallback`（`svc/skill-git-codeload.ts:55-91`）。codeload 产物没有
`.git`，落盘后 `repo_kind = 'plain'`。

`SkillPackageLifecycleService.run`（`svc/skill-package-lifecycle.ts:283-367`）对 git 来源不再
使用。zip、商店包与本地目录来源保留其解压与结构校验（路径穿越、禁止模式），校验通过后直接
落盘到 `<根>/<名称>/`。

新建技能：写入 `<根>/<名称>/SKILL.md` 后执行 `git init`；git 不可用时保留普通目录并返回
降级标记。

### `DES-SKL-008`: 分发即软链

- 换源：分发入口 `installSkillMdSymlink`（`svc/skill-installer-platform.ts:850`）通过
  `ensureLocalRepoPath` 取得技能目录。
- 原子化：把 `cli/skill/install.ts:187-219` 的 `linkRepoToTarget` 提炼到
  `core/skill-library/skill-library-links.ts`，桌面端改为"创建临时链接再 `rename`"，替换现有的
  先 `fs.rm` 再 `fs.symlink`（`svc/skill-installer-platform.ts:927-937`）。
- 复制降级：仅 cherry-studio（`svc/skill-installer-platform.ts:904-921`）与
  `EPERM`、`EACCES`、`ENOTSUP`、`UNKNOWN` 错误码触发，返回结构化降级结果。
- 共享目标：`core/skill-distribution-targets.ts:353` 的 `install` 从复制改为调用
  `linkRepoToTarget`，凭据记录链接类型。
- 脏目标守卫 `inspectDeployTarget`（`svc/skill-deploy-target-guard.ts:59-126`）不变。
- 技能改名（frontmatter `name` 变化）后，对账刷新 `name`；已分发平台的旧名链接在下次分发
  或启动重绑时替换为新名链接。
- 同名冲突组内存在多个未停用技能时，分发入口返回 `NAME_CONFLICT`。
- 移动跟随：`rebindSkillLinks(skillIds)` 遍历激活记录与共享目标凭据中 `skillId` 匹配的链接，
  目标不等于技能当前目录时调用 `linkRepoToTarget` 原子替换。没有激活记录或凭据的链接
  MUST NOT 被修改。

### `DES-SKL-009`: 卸载与删除安全

- `removePlatformSkillDir`（`svc/skill-installer-platform.ts:300-310`）先 `lstat`：符号链接只
  `unlink`；真实目录经 `inspectDeployTarget` 判定为 `unmodified-copy` 才删除，
  `modified-copy` 需要调用方携带用户确认。
- `skill:delete`（`ipc/crud-handlers.ts:193-260`）改为：卸载全部分发链接、删除索引行，技能目录
  默认保留。请求体新增 `moveDirectoryToTrash?: boolean`，为真时调用 `shell.trashItem`，失败
  回退为保留目录并返回警告。
- `skill:deleteAll`（`ipc/version-handlers.ts:120-134`）对技能库根目录 MUST NOT 执行递归删除；
  启用技能库后该方法只清空索引行与分发链接。
- `deleteAllLocalRepos`（`svc/skill-installer-repo.ts`）与
  `deleteManagedVariantContainer` 在启用后对库内目录不执行任何删除。

### `DES-SKL-010`: git 执行器与更新

`core/skill-library/skill-git-executor.ts` 的 `runGit(args, { cwd, remoteUrl, timeoutMs, signal })`
从 `runGitCommand`（`svc/skill-repo-publish.ts:301`）提炼，统一注入 `buildGitSpawnEnv`
（`svc/network-proxy.ts:589`）与 `createGithubCloneAuth`（`svc/skill-installer-utils.ts:272-310`），
错误信息脱敏。该模块必须位于 `core` 且不导入 Electron，代理与 askpass 以注入方式传入。

`skill-git-operations.ts` 的操作与判定：

| 操作 | git 调用 | 结果 |
| --- | --- | --- |
| 读状态 | `status --porcelain=v1 -b`、`rev-parse HEAD`、`remote get-url origin` | 分支、ahead、behind、脏文件数 |
| 检查更新 | `fetch origin <branch>` 后 `rev-list --left-right --count HEAD...origin/<branch>` | up-to-date、update-available、ahead、diverged |
| 执行更新 | `merge --ff-only origin/<branch>` | 成功，或 `LOCAL_CHANGES_CONFLICT`、`NOT_FAST_FORWARD` |
| 回传 | `add -A -- <技能子目录>`、`commit`、`push origin HEAD:refs/heads/<branch>` | 提交哈希，或 `NON_FAST_FORWARD`、`AUTH_FAILED` |

同一仓库目录的 git 操作按 `repo_path` 进入互斥队列串行执行；fetch 并发上限为 2。状态结果
写入 `git_status`（JSON）与 `git_status_checked_at`，列表徽标基于该列，不在启动时运行 git。

更新成功后调用 `refreshProjection`。任何分支都 MUST NOT 自动执行 `stash`、`reset --hard`、
`merge`（非快进）或 `push --force`。

### `DES-SKL-011`: 回传

`skill-repo-publish.ts` 的预览与确认流程保留，但工作目录从 `os.tmpdir()` 的一次性浅克隆改为
技能目录本身。`previewRepoPublish` 直接读取 `git status --porcelain` 生成文件级变更清单；
`publishSkillToGitRepo` 调用 `skill-git-operations.ts` 的回传操作。

`ipc/repo-publish-handlers.ts:83-88` 的 `isManagedRepoPath` 校验改为"技能目录位于技能库根目录
之内且是 git 仓库"。集合仓库的子技能以 `repo_path` 为 cwd，`add -A` 限定在该子技能的相对路径。

推送成功后把 `git_status` 刷新为干净状态。提交身份沿用现有规则（git 全局配置，回退常量）。

### `DES-SKL-012`: 关联远端

`linkSkillDirectoryToRemote(dir, { url, branch })` 按顺序执行，任一步失败则删除本次创建的
`.git` 并恢复为普通目录：

1. `git init`
2. `git remote add origin <url>`
3. `git fetch origin <branch>`
4. `git symbolic-ref HEAD refs/heads/<branch>`
5. `git reset --mixed origin/<branch>`（索引与 HEAD 对齐远端，工作树不变）
6. `git ls-files -z --deleted | xargs -0 git checkout --`（只补全工作树缺失的文件，不覆盖已有
   文件；列表为空时跳过）
7. `git branch --set-upstream-to=origin/<branch>`

分支名未知时先 `git remote show origin` 读取 `HEAD branch`，超时 30 秒。关联后刷新
`repo_kind = 'git'`、`source_url`、`source_branch`。

批量关联作为迁移后的后台任务：并发 2，单项失败记录原因，可重试，不作为迁移完成条件。

### `DES-SKL-013`: 忽略规则与包内符号链接

`core/skill-library/skill-package-ignore.ts` 整合现有谓词（`shared/utils/skill-identity.ts:6-10`
与 `core/skills/package-policy.ts`），指纹计算、复制分发与回传提交共用。`.git`、`.prompthub`、
`.prompthub-migration`、依赖目录与本地环境文件不参与，`.env.example` 等模板文件参与。

符号链接分类沿用 `core/storage-inventory.ts` 的 containment 分类：目标位于技能目录之内为
`internal`，位于之外为 `escaping`，目标不存在为 `dangling`。复制分发对 `internal` 复制目标
内容，对 `escaping` 与 `dangling` 跳过并返回告警清单。软链分发不做处理。

AgentsHub 在技能目录内创建 `.prompthub/` 时，如果该目录是 git 仓库，同步把 `.prompthub/`
追加到 `.git/info/exclude`，MUST NOT 修改仓库的 `.gitignore`。

### `DES-SKL-014`: 安全扫描时点与分发门禁

- 扫描输入从暂存目录改为技能目录，扫描器本身（本地预检与 AI 评估）不变。
- 安装、更新、关联远端与首次发现后调用 `scheduleSafetyScan(skillId)`，单飞行、异步。
- 新增 `assertDistributable(db, skillId)`，在 `installSkillMd`、`installMdSymlink` 与共享目标
  `install` 入口调用。门禁不依赖 `isSkillLibraryActive()`，启用前后都生效：
  - 无扫描结果：先执行本地预检，通过则放行并写入结果。
  - `safety_level = 'blocked'`：拒绝，不可绕过。
  - 高风险且当前内容指纹未被批准：返回结构化 `SAFETY_REVIEW_REQUIRED`，进入既有复核流程。
  - 来源在 `trustedSkillUpdateSourceKeys` 中且预检通过：放行。
- 批准绑定内容指纹，指纹变化后批准失效。

该门禁先于安装即克隆落地，避免出现"已落盘但未扫描即可分发"的窗口。

### `DES-SKL-015`: 版本历史退役

启用技能库后，`finalizePackageInstall`、`createVersion` 与回滚 handler
（`ipc/version-handlers.ts:58-104`）不再写入或使用 `skill_versions`。表与既有数据保留。
详情页的版本历史与回滚入口对技能库技能隐藏。

### `DES-SKL-016`: 导出来源清单

`core/portable-logical-snapshot.ts` 的 `skillFiles` 对技能库技能输出空数组；`skills` 行照常
导出，并附带 `library_path`、`repo_kind`、`remote_head_commit` 与 `git_status`，即来源清单；清单不含技能库目录的绝对路径。
恢复侧（`svc/portable-snapshot-restore.ts`）对这些行只写索引，目标技能库目录由用户选择，`library_state` 置为
`'missing'`；详情页提供"重新克隆"入口，调用 `installToSkillLibrary`，目标为记录的仓库路径。
恢复 MUST NOT 覆盖技能库根目录下的已有目录。

### `DES-SKL-017`: 退役清单

启用技能库后下列路径成为死代码，在清理里程碑删除。删除前每项都先确认无生产调用方。

| 位置 | 退役内容 |
| --- | --- |
| `core/canonical-skill-library.ts` | `publishCanonicalSkill`、`deleteCanonicalSkill`、`hydrateCanonicalSkillWorkspace`、`collectPackageFiles` |
| `core/canonical-skill-db.ts` | `publish`、`restore`、`reconcileCanonicalWorkspaces` |
| `svc/skill-git-clone-cache.ts` | 整个模块 |
| `svc/skill-installer-remote-package.ts:175-321` | `withRemoteGitSkillPackage`、`saveRemoteGitSkillPackage`、`getRemoteGitSkillPackageSnapshot` |
| `svc/skill-installer-replacement.ts:128-194` | `beginManagedRepoReplacement`、`saveToLocalRepoBySkillId` 的替换分支 |
| `svc/skill-package-lifecycle.ts`、`skill-package-lifecycle-desktop.ts` | git 来源的暂存与整目录替换 |
| `rd/stores/skill/skill-source-update-remote.ts` | 整个文件（当前已无生产调用方） |
| `core/runtime-paths.ts:128-136` | `getSkillsDir()` 的全部调用方 |

"转换为托管副本"的界面入口与 `LINKED_LOCAL_UNSUPPORTED` 错误码一并移除。

### `DES-SKL-018`: CLI 一致性

CLI 有独立的技能安装实现（`cli/skill/install.ts:51-117`、`:261-304`），并与桌面端共用
`SkillDB`（实为 `CanonicalSkillDB`，`core/database.ts:64`）与 `getSkillsDir()`。

- `cli/skill/paths.ts:37-51` 与 `install.ts` 的 `getSkillsDir()` 用法替换为技能库目录列表解析；`skill import` 可用 `--root <目录标识>` 指定目标目录，缺省为默认目录。
- `collectSkillDirs`（`cli/skill/install.ts:545-580`）替换为 `discoverSkillLibrary`。
- `skill import` 调用 `installToSkillLibrary`，`skill distribute` 调用 `linkRepoToTarget`。
- CLI 在技能库未启用时拒绝技能写命令并提示先在桌面端完成设置与迁移。

### `DES-SKL-019`: 应用内移动

`core/skill-library/skill-library-move.ts` 导出 `previewSkillMove` 与 `moveSkillInLibrary`。

移动单元的确定：从技能目录向上查找最近的 `.git` 所在目录；不存在时移动单元是技能目录本身。
因此集合仓库的子技能总是整仓库移动，普通目录技能按目录移动。

`moveSkillInLibrary(db, skillId, { targetRootId })` 的步骤：

1. 解析移动单元，校验它位于任一技能库目录或 `.prompthub-migration/` 之内。
2. 目标为 `<目标目录>/<移动单元目录名>`，经 `resolveSkillLibraryPath` 校验。目标位于源目录
   自身或其子目录之下时拒绝。目标已存在时返回 `TARGET_CONFLICT`。
3. 获取该仓库的 git 互斥锁。有进行中的操作时返回 `BUSY`。
4. 同卷时 `rename`。错误码为 `EXDEV` 时进入跨卷流程。
5. 跨卷流程：写移动日志到 `data/operations/skill-library-moves/<moveId>.json`；复制到
   `<目标目录>/.<目录名>.moving-<随机后缀>`，`.git` 必须完整复制；按完整文件清单与哈希校验；
   `rename` 到目标；删除源目录；删除日志。
6. 在单个事务内更新移动单元下全部技能行的 `library_root_id`、`library_path`、`repo_path`、
   `local_repo_path`，并把 `library_state` 置为 `'active'`。
7. 调用 `rebindSkillLinks(受影响技能)`（`DES-SKL-008`）。

启动时处理遗留的移动日志：目标位置通过同一校验则删除源目录并补做第 6、7 步；未通过则删除
目标处的临时或残留目录，源目录保持不变。

源目录的删除只发生在跨卷流程中、目标副本校验通过之后，是运行手册删除禁令的第二个例外。
`previewSkillMove` 返回移动单元路径、目标路径与受影响技能清单，供界面在确认前展示。

## 存储域设计

### `DES-DST-001`: 外部权威资产类别

`spec/rules/storage-evolution-rules.md` 的 Durable Ownership 一节增加"Externally-Owned Asset
Class"条款：用户选定的外部目录中由 git 仓库持有的内容属于外部权威；AgentsHub 只拥有其可重建
索引、来源绑定、用户偏好与派生分析；便携导出对该类资产只输出清单。技能域是该类别的第一个
成员。ADR-20260811-001 第 1 条对其余资源域继续有效。

### `DES-DST-002`: 索引可重建与目录重建

`core/canonical-storage-shadow.ts` 的改动全部以 `isSkillLibraryActive()` 为生效条件。未启用时
保持基线行为，保证迁移前与回滚后旧路径完整可用。

- 启用时域列表跳过 `"skills"`（`CANONICAL_RESOURCE_DOMAINS`，`:168`）。
  `core/canonical-storage-fingerprint.ts` 的目录指纹遍历随之不再遍历 `data/skills/`。
- 启用时 `readCanonicalStorageShadow`（`:402-438`）不读取技能 bundle，`skills` 字段为空数组。
- 启用时暂存阶段（`:239`）不物化技能 bundle。
- `stageCanonicalStorageDatabase`（`:733-831`）在启用时不执行技能插入段（`:760-776`），改为把
  技能库索引表 `skills`、`skill_versions`、`skill_library_picks`、`skill_workflows`、
  `skill_workflow_steps` 加入 `LOCAL_DATABASE_AUTHORITY_TABLES` 的新分类 `skillLibrary`，由
  `copyPreservedDatabaseState` 从源库原样复制。重建因此不丢技能行，启用后
  `preserveSkillAnalysisFields` 对技能表不再需要。
- 启动协调在目录重建完成后调用 `reconcileSkillLibraryIndex` 做增量刷新。

### `DES-DST-003`: 一次性迁移

迁移在 `core/skill-library/skill-library-migration.ts`，由桌面端迁移向导触发。目标技能库目录由用户在向导中选择，日志中的路径都相对于该目录。

日志文件 `data/operations/skill-library-migration/journal.json` 记录状态、每个技能的目标与
状态、每条软链的旧目标。日志写入成功后才执行对应动作。

逐技能处理，数据源是 `data/skills/<id>/files/`：

1. 推导目标相对路径：`repoName/sourceDirectory`。`repoName` 取 `source_url` 的
   `owner/repo` 中的 `repo`，无来源时取技能名；`sourceDirectory` 取同名列，为空表示仓库根。
   不同 `owner` 推导出相同 `repoName` 时，后者改用 `<owner>--<repo>`。
2. 目标已含 `SKILL.md`：用 `computeSkillPackageFingerprintV1Sync`
   （`shared/utils/skill-source-update.ts:477`）比较内容指纹。一致则绑定已有目录；不一致则
   目标改为 `.prompthub-migration/<name>-<id 前 8 位>/<basename>`，标记 `migration-conflict`。
3. 目标不存在：`fs.cp` 到同级临时目录后 `rename`，日志记为完成。
4. 写入行的 `library_path`、`repo_path`、`repo_kind = 'plain'`、`local_repo_path`。行的 `id`
   与用户列不变。

启动时如发现日志处于进行中，先续跑再开放技能操作。迁移完成后在 `settings` 表写入
`skillLibraryMigrationState = 'completed'`，`isSkillLibraryActive()` 自此为真。迁移全程不修改
`data/skills/` 下的 bundle。

### `DES-DST-004`: 软链重绑

扩展 `reconcileManagedSkillSymlinks`（`svc/skill-platform-symlink-reconciliation.ts:139-210`，
启动调用点 `main/index.ts:1478`）：

- 识别旧目标的规则从"basename 为 `repo` 且位于托管根的直接子目录"扩展为三类：
  `<数据根>/data/skills/<id>/…`、`<数据根>/cache/skill-workspaces/<id>`、
  `<数据根>/skills/<variant>/repo`。
- 遍历范围在平台激活记录之外，增加共享目标凭据与"无记录但目标命中旧托管路径"的软链。
- 新目标为 `resolveSkillLibraryPath(root, library_path)`；通过后调用既有的
  `replaceManagedSymlink`（创建临时链接、`rename` 替换）。
- 目标不在旧托管路径下的软链 MUST NOT 被修改。复制产物不处理。

迁移流程在逐技能落盘完成后立即调用一次该重绑。

### `DES-DST-005`: 回滚与降级

- 迁移前调用现有安全点机制创建数据库与 `data/` 的安全点，存放于 `backups/safety-points/`，
  不放在 `data/` 根下。
- 数据库变更为增量列与新表，旧版本启动时忽略。
- 回滚步骤：回退应用版本；按日志把每条软链恢复为旧目标；把 `skillLibraryMigrationState`
  置为空。旧版本从保留的 bundle 读取技能并重新物化工作区。
- 旧 bundle 在迁移验证通过后保留一个版本周期。删除旧 bundle 是独立的显式操作，要求用户
  确认且迁移完成超过 7 天。

### `DES-DST-006`: 启动校验解耦

`DES-DST-002` 移除技能域后，`data/skills/` 不再参与影子读取、指纹与目录清单比对，
`childBundlePaths(root, "skills")` 不再被调用。因此 `data/skills/` 为空、只含归档 bundle，或
含游离文件与 OS 元数据，都不影响启动。

某个技能库目录不可用时，启动照常完成，`discoverSkillLibrary` 对该目录返回 `rootUnavailable`，技能页
显示提示，其他技能库目录与其他资源域不受影响。

## Affected Areas

- Data model: `skills` 表新增 `library_root_id`、`library_path`、`library_state`、`name_source`、`repo_kind`、
  `repo_path`、`library_disabled`、`remote_head_commit`、`git_status`、`git_status_checked_at`
  十列，以及 `library_root_id` 与 `library_path` 的复合部分唯一索引；新表
  `skill_library_picks`。迁移写入 `settings` 表两个键。
- IPC / API: 新增技能库根读写、重扫、迁移、git 状态、更新、回传、关联远端、移入废纸篓的
  通道；`skill:delete` 请求体扩展；全部在 `shared/constants/ipc-channels.ts` 定义。
- Filesystem / sync: 技能文件迁出 `data/`；软链重绑；导出清单；启动校验移除技能域。
- UI / UX: 设置页技能库目录列表；未设置引导；缺失与冲突状态；迁移向导；git 状态与更新面板；
  版本历史入口隐藏。

## Tradeoffs

- 以 `skills` 表复用为索引而不是新建表：保留 `id`、工作流引用与激活记录的兼容性，代价是
  53 列中部分列失去意义（`installed_*` 指纹对 git 仓库不再驱动状态机）。
- 不做递归文件监听：实现简单且避开平台差异，代价是外部改动最多延迟到下次聚焦或刷新。
- 安全扫描从落盘前移到落盘后：换来直接克隆到目标位置，代价是必须依赖分发门禁，因此门禁
  先行落地。
- 启用前保留旧路径代码：保证可回滚与迁移前可用，代价是清理里程碑前存在两套代码路径，由
  `isSkillLibraryActive()` 单点切换。

## Failure And Rollback

- External boundary: git 进程失败按 `LOCAL_CHANGES_CONFLICT`、`NOT_FAST_FORWARD`、
  `NON_FAST_FORWARD`、`AUTH_FAILED`、`SOURCE_UNAVAILABLE` 分类，错误信息脱敏。
- Partial failure behavior: 克隆失败清理临时目录；关联远端失败删除新建 `.git`；迁移按日志
  续跑；重绑失败保持旧链接并计数；应用内移动跨卷失败时源目录完整，目标处的临时或残留
  目录被清理。
- Recovery/rollback: 见 `DES-DST-005`。

## Analyze Result

- Requirement links: 全部 FR 与 NFR 在下方 Traceability 表中有设计、验证与任务。
- Verification links: 每个 `TEST-*` 在对应 `specs/<domain>/spec.md` 的 Verification 段定义。
- Blocking conflicts: 与稳定规范 `behavior/skills.md` 第 2、2.1、2.2、3、4 节及
  `storage-evolution-rules.md` Durable Ownership 的冲突已由用户在 2026-11-29 决策解决，记录于
  ADR-20261129-001。
- Unresolved `[待确认]`: 无。

## Traceability

| Requirement | Design | Verification | Task |
| --- | --- | --- | --- |
| `FR-SKL-001` | `DES-SKL-002` | `TEST-SKL-001` | `T-SKL-010`, `T-SKL-012`, `T-SKL-016`, `T-SKL-017` |
| `FR-SKL-002` | `DES-SKL-003` | `TEST-SKL-002` | `T-SKL-013`, `T-SKL-035` |
| `FR-SKL-003` | `DES-SKL-005`, `DES-SKL-006` | `TEST-SKL-003` | `T-SKL-020`, `T-SKL-021`, `T-SKL-022`, `T-SKL-023`, `T-SKL-024`, `T-SKL-025` |
| `FR-SKL-004` | `DES-SKL-004` | `TEST-SKL-004` | `T-SKL-011`, `T-SKL-014`, `T-SKL-015` |
| `FR-SKL-005` | `DES-SKL-004`, `DES-SKL-008` | `TEST-SKL-005` | `T-SKL-014`, `T-SKL-047` |
| `FR-SKL-006` | `DES-SKL-007` | `TEST-SKL-006` | `T-SKL-030`, `T-SKL-031`, `T-SKL-032`, `T-SKL-033`, `T-SKL-034`, `T-SKL-035`, `T-SKL-037` |
| `FR-SKL-007` | `DES-SKL-008` | `TEST-SKL-007` | `T-SKL-040`, `T-SKL-041`, `T-SKL-042` |
| `FR-SKL-008` | `DES-SKL-009` | `TEST-SKL-008` | `T-SKL-044`, `T-SKL-045`, `T-SKL-046` |
| `FR-SKL-009` | `DES-SKL-010` | `TEST-SKL-009` | `T-SKL-060`, `T-SKL-062`, `T-SKL-063` |
| `FR-SKL-010` | `DES-SKL-011` | `TEST-SKL-010` | `T-SKL-064`, `T-SKL-065` |
| `FR-SKL-011` | `DES-SKL-012` | `TEST-SKL-011` | `T-SKL-066`, `T-SKL-067` |
| `FR-SKL-012` | `DES-SKL-013` | `TEST-SKL-012` | `T-SKL-043`, `T-SKL-048` |
| `FR-SKL-013` | `DES-SKL-014` | `TEST-SKL-013` | `T-SKL-050`, `T-SKL-051`, `T-SKL-052` |
| `FR-SKL-014` | `DES-SKL-015` | `TEST-SKL-014` | `T-SKL-053` |
| `FR-SKL-015` | `DES-SKL-016` | `TEST-SKL-015` | `T-SKL-082`, `T-SKL-083` |
| `FR-SKL-016` | `DES-SKL-017` | `TEST-SKL-016` | `T-SKL-084`, `T-SKL-085`, `T-SKL-086` |
| `FR-SKL-017` | `DES-SKL-017`, `DES-SKL-011` | `TEST-SKL-017` | `T-SKL-087`, `T-SKL-065` |
| `NFR-SKL-001` | `DES-SKL-003` | `TEST-SKL-018` | `T-SKL-013`, `T-SKL-036` |
| `NFR-SKL-002` | `DES-SKL-002` | `TEST-SKL-019` | `T-SKL-012`, `T-SKL-023` |
| `FR-SKL-018` | `DES-SKL-018` | `TEST-SKL-020` | `T-SKL-090` |
| `FR-SKL-019` | `DES-SKL-004`, `DES-SKL-008` | `TEST-SKL-021` | `T-SKL-027`, `T-DST-003` |
| `FR-SKL-020` | `DES-SKL-019` | `TEST-SKL-022` | `T-SKL-070`, `T-SKL-071`, `T-SKL-072`, `T-SKL-073` |
| `FR-DST-001` | `DES-DST-001` | `TEST-DST-001` | `T-DST-007` |
| `FR-DST-002` | `DES-DST-002` | `TEST-DST-002` | `T-DST-001` |
| `FR-DST-003` | `DES-DST-003` | `TEST-DST-003` | `T-DST-002`, `T-DST-004`, `T-DST-005` |
| `FR-DST-004` | `DES-DST-004` | `TEST-DST-004` | `T-DST-003` |
| `FR-DST-005` | `DES-DST-005` | `TEST-DST-005` | `T-DST-006` |
| `FR-DST-006` | `DES-DST-002`, `DES-DST-006` | `TEST-DST-006` | `T-DST-001` |
