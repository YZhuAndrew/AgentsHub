# Tasks: skill-external-editor-open

## T1 契约（packages/shared）

- [x] `ipc-channels.ts`：`SKILL_LIST_EXTERNAL_EDITORS` / `SKILL_OPEN_WITH_EXTERNAL_EDITOR` / `SKILL_STOP_EXTERNAL_EDITOR_WATCH` / `SKILL_EXTERNAL_EDITOR_FILE_CHANGED`
- [x] `types/skill.ts`：`ExternalEditorInfo`、打开请求/结果、变更事件负载
- 验证：TEST-1

## T2 main（先测试后实现）

- [x] `tests/unit/main/external-editors.test.ts`：探测、打开命令、watch 会话生命周期（先红）
- [x] `services/external-editors.ts`：目录/检测/打开/会话（fs.watch 父目录 + basename 过滤 + 防抖 + 去重 + LRU + 寿命 + 自动清理）
- [x] `ipc/skill/external-editor-handlers.ts` + 注册 + preload 暴露
- 验证：TEST-2/3

## T3 renderer

- [x] `useSkillFileExternalEditor.ts` + `SkillFileExternalEditorButton.tsx`（新）
- [x] `SkillFileEditor.tsx` 最小集成（入口条件、强制重载、冲突横幅、stop 生命周期）；如超行数预算先把既有纯 helper 外移到 `skill-file-editor-utils.ts`
- [x] settings store：`lastExternalEditorId` 偏好
- 验证：TEST-4/5

## T4 i18n 与收敛

- [x] i18n ×7（入口、菜单、提示横幅、冲突操作、选择其他应用）
- [x] lint + typecheck + `pnpm test -- --run` 全绿
- [x] `implementation.md` + `pnpm spec:index` + 重新打包安装
