# 执行手册: skill-library-root-authority

本手册面向执行本变更的模型。它只规定工作方式；需求以 `specs/` 为准，设计以 `design.md` 为准，
任务以 `tasks.md` 为准。三者与本手册冲突时，停下询问用户。

## 1. 工作节奏

- 一次会话只推进一个里程碑内的若干任务，不要跨里程碑并行。
- 每个里程碑的最后一条是门禁任务。完成门禁后必须停下，向用户汇报下面三项，得到确认后才进入
  下一个里程碑：完成了哪些任务、全量验证的实际结果、遇到的偏离与未决问题。
- 开工前按顺序通读：`AGENTS.md`、`proposal.md`、`specs/skills/spec.md`、
  `specs/data-storage/spec.md`、`design.md`、`tasks.md`。
- 一次只处理一个任务。完成一个再做下一个。

## 2. 硬性规则

1. 测试先行。先写会失败的测试并看到它因为正确的原因失败，再写实现。
2. 不提交。只有用户明确要求提交时才执行 git 提交，提交前阅读
   `spec/rules/submission-traceability-rules.md`。
3. 测试一律使用临时目录。任何测试、脚本或演练都不得写入或删除真实的 AgentsHub 数据目录与
   用户真实的技能目录。迁移演练只针对数据目录的副本。
4. 禁止对任何技能库目录下的目录做递归删除。只有两个例外：用户在界面上显式选择“移入废纸篓”；应用内移动的跨卷流程在目标副本校验通过后删除源目录。
5. 不改动的范围：prompt、rule、mcp、agent 资源域的 bundle 逻辑；`skill_versions` 表与既有
   数据；`data/skills/` 下的旧 bundle（只能由用户显式触发的清理操作删除）。
6. 代码规模：新文件不超过 1000 行，任何文件不超过 2000 行，函数不超过 50 行。超出时先拆分。
7. 类型：导出函数必须有显式返回类型；禁止 `any` 与 `@ts-ignore`；类型断言必须附注释说明原因。
8. 文案：所有用户可见文本走 i18n，`zh.json` 与 `en.json` 同时新增键；主进程抛出的错误信息
   用英文。
9. IPC：通道字符串只定义在 `packages/shared/constants/ipc-channels.ts`；handler 必须校验入参
   并返回结构化错误，不得让主进程崩溃。
10. git 禁止清单：`stash`、`reset --hard`、`clean`、非快进 `merge`、`push --force`。
    `design.md` 关联远端步骤中的 `reset --mixed` 是唯一允许的 reset。
11. 遇到下列任一情况立即停下询问用户，不自行决定：代码与稳定文档不一致且 `design.md` 没有
    说明；需要改动第 5 条列出的范围；一个任务存在两种后果不同的实现方式；现有测试与安全门禁
    冲突且无法通过补齐测试数据解决；需要修改本变更的需求或设计。
12. 每个任务完成后立即在 `tasks.md` 勾选，并在 `implementation.md` 的 Verification 段追加一行：
    任务编号、改动文件、验证命令、结果、跳过项及原因。

## 3. 每个任务的执行循环

1. 读任务编号对应的 `DES-*` 与 `TEST-*` 条目。
2. 整文件读取将要修改的现有代码，不要只读片段。
3. 写测试或新增用例，运行并确认失败原因正确。
4. 写最小实现。
5. 运行该测试并确认通过。
6. 运行所在包的类型检查，以及被改动模块的既有测试。
7. 勾选任务并记录实施日志。

## 4. 验证命令

单个文件：

```bash
cd apps/desktop && pnpm vitest run tests/unit/main/<文件名>.test.ts
cd packages/core && pnpm test <文件名片段>
cd apps/cli && pnpm test
```

全量验证，每个里程碑门禁执行一次：

```bash
cd packages/shared && pnpm test && pnpm typecheck
cd packages/core && pnpm test && pnpm typecheck
cd packages/db && pnpm typecheck
cd apps/cli && pnpm test && pnpm typecheck && pnpm lint
cd apps/desktop && pnpm typecheck && pnpm vitest run
cd <仓库根> && pnpm lint
cd <仓库根> && pnpm spec:index && pnpm spec:traceability && pnpm spec:test
```

发布前另跑 `pnpm verify:release:quick`。全量测试失败时，记录失败的完整输出，不得跳过。

## 5. 已知环境坑

- 仓库根目录的 `pnpm test -- <path> --run` 会报 `Unknown option: 'run'`。桌面端测试一律
  `cd apps/desktop && pnpm vitest run <path>`。
- `packages/shared` 的测试用 `node --test`，不是 vitest；`packages/db` 没有测试脚本，数据库
  迁移的测试写在 `packages/core/tests/`，使用 `new DatabaseAdapter(":memory:")` 加真实 schema。
- `renderWithI18n` 是异步函数且默认语言是英文，必须 `await renderWithI18n(<X />, { language: "zh" })`；
  `screen` 与 `fireEvent` 从 `@testing-library/react` 导入。
- `tests/helpers/window.ts` 的 `window.api` mock 按域组织。新增 IPC 方法后要扩展 helper，或用
  `api.skill = { ...api.skill, 新方法: vi.fn() }` 合并覆盖，否则相关测试会因 `undefined` 失败。
- APFS 默认大小写不敏感。用错误大小写的路径写文件后再对该路径执行 `rm`，会删掉真实文件。
  创建文件后用正确路径 `ls` 确认，不要对猜测的路径执行删除。
- `pnpm lint` 的文件行数检查会扫描未跟踪文件，`.gitignore` 不生效。包根目录下散落的构建产物
  会挡住 lint，应当删除产物而不是改基线。
- 新增 `spec/changes/active/` 下的文件夹后必须运行 `pnpm spec:index`，否则发布校验的
  governance 项失败。
- 命令行的工作目录可能在中途回到仓库根。跨命令使用绝对路径，或在每条命令里显式 `cd`。
- `pnpm verify:release:quick` 的失败分片可单独复跑：
  `cd apps/desktop && pnpm exec vitest run tests/unit --shard N/8 --minWorkers 2 --maxWorkers 2`。
- 模块测试通过参数注入 fs 与 git 执行器，不要 mock `node:fs` 的模块说明符。
- 测试断言 i18n 文案时用中英文都能匹配的正则，因为测试环境默认语言是英文。
- `isSkillLibraryActive()` 在真实数据上要到 M7 迁移完成后才为真。M1 至 M6 的功能验证依靠
  测试中的启用 fixture。需要手工验证时，用一个独立的数据根目录（boot pointer 指向临时目录），
  并在该副本的 `settings` 表把迁移状态置为已完成，不要改真实数据的设置。

## 6. 里程碑与门禁

| 里程碑 | 内容 | 进入条件 | 门禁通过标志 |
| --- | --- | --- | --- |
| M0 | 收尾在途工作、分支与基线、数据备份 | 用户授权提交 | 工作区只含本变更文件；基线结果已记录 |
| M1 | 技能库目录设置、发现与对账 | M0 通过 | 新增 core 与 desktop 测试全绿；设置页可用 |
| M2 | 读写直通技能目录 | M1 通过 | 往返集成测试通过；启用后无 bundle 与工作区产生 |
| M3 | 安全扫描时点与分发门禁 | M2 通过 | 门禁测试通过；既有平台测试全绿 |
| M4 | 安装即克隆 | M3 通过 | 克隆产物保留 `.git`；失败不留半成品 |
| M5 | 分发即软链与删除安全 | M4 通过 | 软链原子创建；删除安全测试通过 |
| M6 | git 更新、回传与关联远端 | M5 通过 | 本地裸仓库充当远端的测试全绿 |
| M7 | 存储解耦、迁移与软链重绑 | M6 通过 | 副本演练通过；用户在真实数据上确认迁移结果 |
| M7b | 应用内移动技能 | M7 通过 | 移动与跨卷恢复测试通过；移动后软链立即重绑 |
| M8 | 退役清理、导出清单与 CLI | M7b 通过 | 死代码删除后全量验证全绿 |
| 收敛 | 规则与稳定文档、ADR、归档 | M8 通过 | `pnpm spec:test` 通过 |

M7 的演练任务必须先于真实迁移完成。演练未通过时不得在真实数据上执行迁移，也不得把
`skillLibraryMigrationState` 写成已完成。

## 7. 迁移演练步骤

1. 退出 AgentsHub，确认进程已结束。
2. 把数据根目录下的 `data/` 与 `config/` 复制到一个新建的临时目录。
3. 在 `packages/core` 写一个临时 vitest 文件：用 `configureRuntimePaths({ userDataPath: <副本根> })`
   指向副本，把副本 `settings` 表的 `skillLibraryRoots` 设为只含一个空的临时技能库目录的数组，
   再调用迁移服务并把该目录指定为目标。不要修改真实的 boot pointer，不要启动应用。
4. 校验并打印：技能行数前后一致；每行的 `library_path` 拼接后存在 `SKILL.md`；同名一致与
   不一致的技能数；`data/skills/` 下文件的哈希前后一致。
5. 在副本上执行中断重跑：在迁移中途抛出异常后重新调用，确认结果与未中断时一致。
6. 把命令与结果写入 `implementation.md`，然后删除临时测试文件与副本。

## 8. 完成定义

- `tasks.md` 全部勾选，`implementation.md` 每条验证都有命令与结果。
- 全量验证与 `pnpm spec:test` 全绿。
- 用户在真实数据上完成迁移并确认技能可见、软链可用。
- `spec/rules/storage-evolution-rules.md` 与稳定文档已同步，ADR-20261129-001 为 Accepted。
- 目标版本发布后变更已归档。
