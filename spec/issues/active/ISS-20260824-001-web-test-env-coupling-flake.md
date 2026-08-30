# ISS-20260824-001: web 测试套件存在并发/顺序相关的环境耦合 flake

## 现象

`pnpm --filter @agentshub/web test`（70 个测试文件）在本机全量运行时间歇失败，
失败形态随运行变化，单文件单独运行始终通过：

- 形态 A（2026-08-24 两次观察）：14 个文件 / 20 个用例失败，错误为
  `AuthServiceError(409) Username already exists`（如 `prompt-workspace.test.ts`
  的 `createOwnerUser()` 注册 `workspaceadmin`）。
- 形态 B（同日另一次观察）：6 个文件在**收集阶段**报
  `Invalid environment configuration: - JWT_SECRET: Required`
  （`src/config.ts loadConfig` 经模块级导入触发，如 `auth-rate-limit.ts`、
  `sync-orchestrator.ts` 的依赖链），355 个用例本身全部通过。

## 已排除

- 与 2026-08-24 的 canonical inventory 修复无关：`git stash` 后在干净 main HEAD
  上复现同样失败。
- 与 `PROMPTHUB_TEST_DATABASE_TEMPLATE` 残留模板无关：该变量未在环境中设置，
  global-setup 每次生成的模板仅含 schema。

## 初步定位（待修复时验证）

web 服务代码存在模块级 env/单例耦合：`src/config.ts` 在导入期执行 `loadConfig()`
并强校验 `JWT_SECRET`；`apps/web/src/database.ts getServerDatabase()` 用模块级
`initialized` 标志缓存数据库，而 `packages/db closeDatabase()` 不复位该标志，
且初始化结果依赖调用时的 `DATA_ROOT`。测试文件各自在 `configureTestEnv()` 里设置
env 后才动态 import，但全量并发跑时 import 顺序/worker 复用使部分文件读到其他文件的
env 快照或残留单例，产生「用户名已存在」或「JWT_SECRET 缺失」两种形态。

与记忆中 2026-08 工作区会话记录的「web JWT_SECRET 并行 flake」为同一问题族。

## 影响

- `pnpm verify:release:quick` / 完整 harness 的 `web-test` 关卡间歇性红灯，
  可能阻塞发布验证；desktop/core/cli/shared 套件不受影响。

## 建议方向

1. `config.ts` 延迟化：不在模块顶层执行强校验的 `loadConfig()`，改为首次访问时加载；
   或提供显式 `initConfig()` 供服务入口/测试 setup 调用。
2. web 测试统一通过 `vitest` `setupFiles` 或 `globalSetup` 注入 env，禁止依赖
   「import 前 setenv」的隐式顺序。
3. `getServerDatabase()` 的 `initialized` 标志应能被 `closeDatabase()` 复位
   （或改由 `@agentshub/db` 提供统一的 open/close 状态查询），保证同文件多用例、
   跨文件的 DATA_ROOT 切换可靠重建。

## 记录

- 发现于 2026-08-24 canonical-inventory-trash-tolerance 变更的发布验证阶段；
  证据日志 `/tmp/web-full.log`（本机临时文件，结论已摘录于此）。
