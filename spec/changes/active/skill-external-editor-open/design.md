# Design: skill-external-editor-open

## 边界与所有权

| 关注点 | 归属 |
| --- | --- |
| IPC 通道、类型 | `packages/shared`（`ipc-channels.ts`、`types/skill.ts`） |
| 编辑器目录/检测/打开/监视 | `apps/desktop/src/main/services/external-editors.ts`（新） |
| handler 注册与校验 | `apps/desktop/src/main/ipc/skill/external-editor-handlers.ts`（新） |
| preload | `apps/desktop/src/preload/api/skill.ts` |
| 工具栏入口 + 会话编排 | `SkillFileExternalEditorButton.tsx`（新）+ `useSkillFileExternalEditor.ts`（新 hook）；`SkillFileEditor.tsx` 仅做最小集成（保持 <1500 行，必要时先外移既有纯 helper 到 `skill-file-editor-utils.ts`） |
| 上次编辑器偏好 | settings store（renderer 持久化，沿用现有 settings 通道；不新增 DB 字段） |

## 契约（packages/shared）

```ts
SKILL_LIST_EXTERNAL_EDITORS: "skill:listExternalEditors"
SKILL_OPEN_WITH_EXTERNAL_EDITOR: "skill:openWithExternalEditor"
SKILL_STOP_EXTERNAL_EDITOR_WATCH: "skill:stopExternalEditorWatch"
SKILL_EXTERNAL_EDITOR_FILE_CHANGED: "skill:externalEditor:fileChanged" // main→renderer

interface ExternalEditorInfo { id: string; name: string; }
interface SkillOpenWithExternalEditorRequest {
  editorId?: string;      // 目录内已知编辑器
  appPath?: string;       // 「选择其他应用…」的 .app 绝对路径（macOS）
  filePath: string;       // 绝对路径，必须已存在且为文件
}
// 返回 { opened: true; watchKey: string }
// 事件负载 { path: string }（绝对路径）
```

信任级别：`filePath` 为渲染层传入的绝对路径，与既有 `skill:readLocalFileByPath` 等通道同级；主进程校验绝对路径 + 存在 + 是文件。

## main 服务（external-editors.ts）

- **目录**：macOS 候选（displayName + `open -a` 名称 + 探测路径 `/Applications/<X>.app`、`~/Applications/<X>.app`）：Visual Studio Code、Zed、Typora、Cursor、Windsurf、Sublime Text、Obsidian、CotEditor、BBEdit、MacVim、Nova、TextMate、WebStorm；Windows/Linux 用 `where`/`which` 探测 `code/zed/typora/subl` 等可执行文件。`listInstalledEditors()` 返回存在项。
- **打开**：macOS `open -a <name|appPath> <file>`；Win/Linux spawn 分离进程。失败透出 sanitized stderr。
- **监视**：`startWatchSession(filePath)` — fs.watch 父目录过滤 basename，400ms 防抖，事件 `{ path }`；Map<path, session> 去重；上限 8 会话（LRU）、单会话寿命 2h、文件删除/watcher error 自动清理；`stopWatchSession(filePath)`。
- 打开成功即建立会话；handler 在 renderer 退出/切换时收到 stop。

## renderer

- `useSkillFileExternalEditor`（新 hook，挂在 SkillFileEditor 内）：持有 `repoPath`（`localPath ?? getRepoPath(skillId)`，懒解析）、活动监视路径、订阅 `SKILL_EXTERNAL_EDITOR_FILE_CHANGED` 按 path 过滤 → 回调 SkillFileEditor。
- `SkillFileEditor` 增量（~30 行）：`canUseExternalEditor = !fileSource && !readOnly && isEditableFile(selectedFile) && api 可用`；工具栏按钮；`onFileExternallyChanged` 回调：文件不在 `modifiedFiles` → 从 `loadedFiles` 删除该条目并 `loadSelectedFileContent`（强制重载）+ `onSave?.()`；有脏编辑 → 置冲突态，横幅提供「加载外部版本」（删除 modifiedFiles + loadedFiles 条目后重载）。
- 卸载/切换文件时 `stopWatchSession`。
- 偏好：settings store 新增 `lastExternalEditorId`（renderer 持久化），菜单排序置顶标注「上次使用」。

## 测试策略（FR → TEST）

- main 服务单测：目录探测（fs.stat DI：装/未装/~/Applications 命中）、打开命令构造（平台分支 + appPath 分支 + 失败透出）、watch 去重/防抖/删除清理/stop/LRU/寿命、事件只对匹配 path 发送。
- handler：入参校验（缺 filePath、不存在、目录）、stop 未知 path 安全空转。
- renderer：hook + 按钮组件（菜单渲染已安装项、选择调用 IPC、卸载 stop）、编辑器集成（未脏自动重载调用、脏编辑冲突横幅、加载外部版本丢弃本地编辑）。
- i18n 7 locale 键齐全。

## 兼容与回滚

- web/CLI 不注册通道，入口自然隐藏（api 探测）。
- 回滚 = 移除入口与通道；无 DB/schema 变更，settings 新键可残留无害。
