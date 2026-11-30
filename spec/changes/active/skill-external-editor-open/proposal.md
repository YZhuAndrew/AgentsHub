# Proposal: skill-external-editor-open

## Why

Skill 详情页内置的文件编辑器对 Markdown 长文编辑体验较弱（无所见即所得、无多文件搜索等）。用户习惯使用 Typora、Zed、VS Code 等本机已安装的编辑器编辑文档，希望在文件编辑器中一键用外部编辑器打开当前文件，保存后应用内自动感知并刷新，避免手工来回同步。

## Scope

- 文件编辑器工具栏新增「用外部编辑器打开」入口（仅磁盘型来源：canonical skill 与 localPath 模式；`fileSource` 虚拟来源、只读模式不显示）：
  - 主进程扫描常见编辑器目录，返回本机已安装编辑器清单（VS Code、Zed、Typora、Cursor、Windsurf、Sublime Text、Obsidian 等，含 macOS `~/Applications`）；另提供「选择其他应用…」走系统应用选择框。
  - 选择后用系统方式打开当前文件（macOS `open -a`；Windows/Linux spawn 对应可执行文件）。
- **外部保存感知**：打开文件后主进程监视该文件（父目录 watch + 文件名过滤 + 防抖），变更经事件通道推送渲染层；应用内未脏时自动重载文件内容并刷新技能状态，应用内有未保存编辑时不覆盖，给出「加载外部版本」冲突入口。
- 会话生命周期：按打开文件建立监视会话（去重、上限、最长寿命），编辑器关闭/切换文件/组件卸载时停止监视。
- 记住上次使用的编辑器（排序置顶，不自动打开）。

## Non-goals

- 不做双向实时同步协议之外的能力：不监听整个技能目录，只监视已打开的单个文件。
- 不修改外部编辑器的安装检测配置界面（无编辑器设置页；「选择其他应用…」兜底）。
- `fileSource` 虚拟来源（插件/Agent 配置面板）暂不支持外部打开。
- web / CLI 端不支持（无 Electron 主进程）。
- 不做文件夹级外部打开（已有「在文件管理器中显示」能力）。

## Risks

- 外部编辑器保存语义差异（原子替换、多次写）：watch 父目录过滤文件名 + 防抖合并，避免半写状态触发刷新。
- 监视会话泄漏：refcount 去重、会话上限、最长寿命、文件删除/错误自动清理；渲染层卸载显式 stop。
- 打开不受信任路径：仅接受渲染层已有能力的绝对路径（与既有 `skill:readLocalFileByPath` 同信任级别），主进程校验存在且为文件。

## Impacted flows

Skill 详情页文件编辑器（canonical 与 external localPath 两种模式）、主进程 IPC 面、preload 暴露、设置存储（上次编辑器偏好）。
