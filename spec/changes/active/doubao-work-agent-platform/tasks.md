# Tasks

- [x] T1 确认豆包本地 skills 根目录证据（本机 `~/Doubao/skills`，产品入口 doubao.com/work）
- [x] T2 建立 change 文件夹并记录证据与边界
- [x] T3 先写失败测试：能力表平台总数 39 + `doubao` planned sessions + 根目录/skills 契约断言
- [x] T4 `packages/shared/constants/platforms.ts` 注册 `doubao`（order + 条目）
- [x] T5 `packages/shared/constants/agent-platform-capabilities.ts` 登记 `doubao`
- [x] T6 `PlatformIcon.tsx` + `assets/platforms/doubao.png`
- [x] T7 聚焦测试 + typecheck
- [x] T8 converge：`spec/knowledge/reference/agent-platforms.md`、implementation.md、`pnpm spec:index`
- [x] T9 修正建模（用户实测）：技能根改到 `~/Library/Application Support/Doubao/<Profile>/.doubao/agent_mode/workspace/.user_skills`，区分 `.user_skills`（用户技能，分发目标）与 `.skills`（豆包内置，禁写）；注册表 rootDir/fallbacks/skillsRelativePath 修正 + 测试 + 知识文档 + 重新构建安装本地测试包

## Verification Items

- `pnpm test -- tests/unit/services/agent-platform-capabilities.test.ts --run`
- `pnpm test -- tests/unit/renderer/agent-root-paths.test.ts --run`
- desktop/shared/core typecheck
