# Implementation: skill-external-editor-open

## 实际落地（2026-09-08）

### T1 契约（packages/shared）

- `ipc-channels.ts`：`SKILL_LIST_EXTERNAL_EDITORS` / `SKILL_OPEN_WITH_EXTERNAL_EDITOR` / `SKILL_STOP_EXTERNAL_EDITOR_WATCH` / `SKILL_SELECT_EXTERNAL_EDITOR_APP` / `SKILL_EXTERNAL_EDITOR_FILE_CHANGED`（main→renderer 事件）。
- `types/skill.ts`：`ExternalEditorInfo`、`SkillOpenWithExternalEditorRequest/Result`、`SkillExternalEditorFileChangedEvent`。

### T2 main

- 新增 `services/external-editors.ts`：
  - 13 项编辑器目录（VS Code / Zed / Cursor / Windsurf / Typora / Sublime / Obsidian / CotEditor / BBEdit / MacVim / Nova / TextMate / WebStorm）；macOS 探测 `/Applications` + `~/Applications` 的 .app 包，Windows/Linux 探测 PATH 可执行文件（`where`/`which`）。
  - 打开：macOS `open -a <name|appPath> <file>`；Win/Linux 分离 spawn。未知 id → `EXTERNAL_EDITOR_UNKNOWN`；文件缺失 → `EXTERNAL_EDITOR_FILE_NOT_FOUND`；启动失败 → `EXTERNAL_EDITOR_LAUNCH_FAILED`（sanitized stderr）。
  - 监视会话：fs.watch 父目录 + basename 过滤 + 400ms 防抖；按路径去重、上限 8（LRU）、寿命 2h、rename 后存在性检查（50ms）实现删除自清理、watcher error 自清理。依赖（fileExists/watch/now）懒解析，便于测试注入可变 mock。
- 新增 `ipc/skill/external-editor-handlers.ts`：清单、打开（成功后启动会话并把变更事件按 path 发回请求方 renderer；会话失败不影响已成功的打开）、停止（非法载荷安全空转）、「选择其他应用…」（macOS .app 选择框，其余平台文件选择）。`skill.ipc.ts` 注册。
- `preload/api/skill.ts`：`listExternalEditors` / `openWithExternalEditor` / `stopExternalEditorWatch` / `selectExternalEditorApp` / `onExternalEditorFileChanged`。

### T3 renderer

- 新增 `SkillFileExternalEditor.tsx`：工具栏下拉按钮（检测清单 + 「上次使用」置顶徽标 + 「选择其他应用…」；菜单外点击/Esc 关闭；last-used 存 localStorage `prompthub.lastExternalEditorId`，UI-only 偏好）；`SkillFileExternalEditorBanner` 状态条。
- 新增 `useSkillFileExternalEditor.ts`：路径解析（`localPath ?? getRepoPath(skillId)`）、打开后启动会话、订阅变更事件（按 watch path 过滤）：文件无脏编辑 → 强制重载 + `onSave` 通知宿主；有脏编辑 → 冲突态；「加载外部版本」= 丢弃该文件本地编辑（`discardLocalEdits` 回调）+ 强制重载；卸载/切换文件停止旧会话。
- `SkillFileEditor.tsx` 集成（`fileSource` 虚拟来源与只读模式不显示；无 Electron bridge 时按钮自然隐藏）；为守住 1500 行预算，将 3 个纯 helper（selectVisibleFileEntries / getInitialSelectedFile / retainLoadedFiles）外移至 `skill-file-editor-utils.ts`，主文件 1487 行。
- `loadSelectedFileContent` 增加 `{ force?: boolean }` 选项支持强制重载（默认行为不变）。

### i18n

- `skill.externalEditor*` 11 键 × 7 locale。

## 验证

- 新增测试 4 文件 36 用例全绿：
  - `tests/unit/main/external-editors.test.ts`（16）：目录探测（/Applications、~/Applications、win/linux PATH）、打开命令构造（目录 id / appPath / win-linux 可执行 / 未知 id / 文件缺失 / 启动失败）、防抖合并、跨文件事件过滤、会话去重与 stop 幂等、缺失文件拒绝、LRU 驱逐、删除自清理、寿命上限。
  - `tests/unit/main/external-editor-ipc.test.ts`（7）：通道注册、入参校验、打开+会话事件转发、会话失败不回滚打开、stop 容错。
  - `tests/unit/components/skill-file-external-editor.test.tsx`（5）：无 bridge 不渲染、清单与选择打开、上次使用置顶徽标、选择其他应用、懒解析路径。
  - `tests/unit/components/skill-file-external-editor-hook.test.tsx`（8）：路径解析（canonical/localPath）、切文件停旧会话、未脏自动强制重载+onSave、脏编辑冲突不覆盖、接受外部版本丢弃本地编辑、跨路径事件忽略、卸载停会话、禁用态。
- 既有 `skill-file-editor.test.tsx` 29 用例全绿（helper 外移与 force 选项均为兼容重构）。
- 本次触碰文件 ESLint 0 错误；desktop `tsc --noEmit` 通过；全量 `pnpm test -- --run` 结果见提交前记录。

## 决策记录

- 「上次使用的编辑器」存 localStorage（UI-only 偏好）而非 settings 表：不新增跨进程契约，回滚无残留；后续如需云同步再迁 settings。
- 监视粒度为「单文件会话」而非目录级：与 spec 一致，避免整目录写放大误刷新。
- 冲突（应用内脏编辑 + 外部保存）不自动覆盖，由用户显式选择加载外部版本；自动刷新仅限无脏编辑场景。
- SkillFileEditor.tsx 净增行数控制在 1500 行内（1492 → 1487），外移均为纯函数/新文件，无行为改动。

## 遗留与后续

- `fileSource` 虚拟来源（插件/Agent 配置面板）暂无磁盘路径概念，不支持外部打开；如需支持要给 fileSource 增加可选 `resolveAbsolutePath`。
- Windows 下 Typora 等以可执行名探测，未覆盖自定义安装路径（「选择其他应用…」兜底）。
