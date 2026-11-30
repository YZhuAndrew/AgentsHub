# Tasks: skill-my-repos-sync-back

## T1 契约（packages/shared）

- [x] `ipc-channels.ts` 新增 `SKILL_PREVIEW_REPO_PUBLISH` / `SKILL_PUBLISH_TO_REPO` / `SKILL_REPO_PUBLISH_PROGRESS`
- [x] `types/skill.ts` 新增发布请求/预览/结果/文件变更类型
- 验证：shared 包 typecheck；TEST-1

## T2 main 服务（先测试后实现）

- [x] `tests/unit/services/skill-repo-publish.test.ts`：diff 纯函数、mirror、空 diff 不提交、错误透出、清理、linked-local 拒绝、路径穿越拒绝（先写，红）
- [x] `services/skill-repo-publish.ts`：解析/定位/clone/diff/mirror/commit/push 编排 + `runRepoPublishGit`（复用 askpass 与代理环境）
- [x] 归一匹配纯函数（main 侧 GitHub host/owner/repo/branch/directory 匹配）
- 验证：单测绿；TEST-2/3/4/5

## T3 IPC 与 preload

- [x] `ipc/skill/repo-publish-handlers.ts`：输入校验 + 进度事件转发；`skill.ipc.ts` 注册
- [x] `preload/api/skill.ts` 暴露 `previewRepoPublish` / `publishSkillToRepo` / `onRepoPublishProgress`
- [x] handler 校验测试（非法入参/未知技能/非 GitHub 来源）
- 验证：TEST-6

## T4 独立视图与导航

- [x] `SkillStoreView` 增加 `"my-repos"`；`SkillManager.tsx` 懒加载分支
- [x] `SkillMyReposView.tsx`：复用仓库面板 + 按仓已安装清单 + 状态徽标 + 发布入口
- [x] `SidebarSkillPanel.tsx`：新增顶级导航项；来源列表移除 `my-github`；`normalizeSkillStoreSourceIdForRuntime` 归一
- [x] 浏览深链：仓库卡片 → 商店并选中该来源
- 验证：TEST-7/8

## T5 发布动作与审阅对话框

- [x] store slice：`publishSkillToRepo` action + in-flight 状态 + 成功后 baseline 写入与状态翻转
- [x] `SkillRepoPublishDialog.tsx`：进度、diff 清单、提交信息、conflict 警示
- [x] i18n：`en/zh/zh-TW/ja/fr/de/es` 全量新增键
- 验证：TEST-9/10

## T6 收敛

- [x] `pnpm lint` + typecheck + `pnpm test -- --run` 全绿
- [x] `implementation.md` 记录实际落地与验证
- [x] `pnpm spec:index`
