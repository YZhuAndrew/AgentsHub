# Tasks: skill-source-update-clone-reuse

## ③ 主进程 git 克隆缓存

- [x] T-301 `skill-git-clone-cache.ts`：key 构建、per-key 串行、TTL 命中、失败作废回退、上限淘汰、stale sweep、clear/reset 测试钩子
- [x] T-302 单测 `tests/unit/main/skill-git-clone-cache.test.ts`（先写，覆盖上述全部分支）
- [x] T-303 `withRemoteGitSkillPackage` / `saveRemoteGitSkillPackage` 接线替换 mkdtemp 块
- [x] T-304 既有回归：`skill-git-codeload-fallback.test.ts`、`skill-installer-remote-package.test.ts` 全绿（含 fs mock 改 importOriginal、4 处 rm 语义断言更新）

## ② 检查结果短 TTL 复用（渲染层）

- [x] T-311 `skill-registry-actions.ts`：检查缓存写入/读取/失效 + `updateInstalledSkillFromSource` 复用 + 未命中回传 requestId
- [x] T-312 单测 `tests/unit/stores/skill-store-source-check-reuse.test.ts`：复用不二次解析、updated_at 失效、TTL 失效、成功后失效、未命中带 requestId
- [x] T-313 既有回归：`skill-store-source-update-failures.test.ts` 全绿

## ④ 阶段文案

- [x] T-321 `SkillStoreUpdateReviewDialog` 增加 `progressLabel` prop 并在按钮内渲染
- [x] T-322 `SkillFullDetailPage` 来源预览弹窗传 `formatSourceUpdateProgressLabel(...)`（安全确认弹窗为 ConfirmDialog 封装，按 design.md 不改）
- [x] T-323 组件渲染用例 + i18n 完整性回归（复用既有 key，无新增）

## 收敛

- [x] T-331 全量 `pnpm test -- --run`（desktop）：5983–5984 通过，仅 2 个与本变更无关的 flaky（agents-workspace / agent-local-source，单独重跑全绿）；`pnpm lint` 0 错；`tsc --noEmit` 通过
- [x] T-332 `spec:index` 再生成 + `pnpm spec:index:check`、`pnpm spec:traceability` 通过
- [x] T-333 implementation.md 记录实际落地与验证结果
