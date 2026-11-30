# Proposal: git-spawn-proxy-resolution

## Why

技能的 git 安装/更新检查通过 `childProcess.spawn("git", …)` 完成。当前代理链路有两个缺口：

1. **manual 模式**依赖 `applyProxyEnvironment` 把代理写进主进程 `process.env`，子进程继承生效——但这是隐式的环境副作用，没有集中、可测试的 git 专用 env 构造；一旦 mode 为 `system`，`applyProxyEnvironment` 会**恢复原始 env**（GUI 启动下通常没有代理变量），导致 Electron 会话走了系统代理而 spawn 的 git 直连。
2. **无本地代理探测**：用户本机跑着代理（如 127.0.0.1:7890）但应用未配置时，git 克隆 github.com 失败只会得到 DNS 提示，不知道有现成代理可用。

skills-hub 的做法（把代理统一传给 git CLI + TCP 探测本机常见代理端口）值得吸收。

## Scope

- `network-proxy.ts` 新增 `buildGitSpawnEnv()`：manual 模式显式产出 `HTTPS_PROXY/HTTP_PROXY/ALL_PROXY(/小写) + NO_PROXY`；system 模式经 Electron `session.resolveProxy` 解析系统代理 URL 后产出同样 env；direct 模式返回空（维持现状）。
- 新增 `detectLocalProxy()`：TCP 探测 `127.0.0.1` 常见代理端口（7890/7897/1087/1080/8118/10809），单个端口短超时，命中即返回 `http://127.0.0.1:<port>`。
- git spawn 三个调用点（clone、ls-remote、branch --show-current）统一改用 `buildGitSpawnEnv()`（保留 auth env 合并）。
- 克隆失败诊断扩展：在现有 GitHub DNS 提示旁增加本地代理提示（检测到代理且当前未在 manual 模式使用时，追加建议文案）。
- 新 IPC `settings:detectLocalProxy` + 设置页网络区的「检测本地代理」入口（检测到后提示可在手动代理中填入）。
- i18n 键 ×7 locale。

## Non-goals

- 不改 codeload/fetch 路径（`fetchWithNetworkProxy` 已覆盖）。
- 不支持 SSH（git@）URL 的代理（ssh 需要 ProxyCommand，另立变更）。
- 不自动把探测到的代理写入设置：只提示，由用户确认（避免把无关端口的监听服务误当代理）。

## Risks

- `session.resolveProxy` 依赖 Electron 运行时；测试通过注入 resolver 规避，运行时解析失败回退为无代理 env 并告警。
- 探测端口仅是启发式，可能命中非代理服务：仅作为提示与 clone 失败诊断，不改变默认行为。

## Impacted flows

技能商店安装/更新检查（git clone/ls-remote）、GitHub 仓库源面板、设置页网络区、技能导入失败诊断文案。
