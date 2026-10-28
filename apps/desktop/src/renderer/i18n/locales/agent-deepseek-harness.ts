const en = {
  deepseekHarness: {
    loading: "Loading DeepSeek Harness profiles...",
    loadFailed: "DeepSeek Harness profiles could not be loaded.",
    noProfile: "No profile",
    selectProfile: "Select profile",
    refresh: "Refresh",
    installPlugin: "Install plugin",
    cliUnavailable:
      "The dsh CLI is unavailable. You can inspect profiles, but plugin changes require the official CLI.",
    pluginList: "Profile plugins",
    profilesPath: "Profiles",
    emptyPlugins: "This profile has no declared plugins.",
    noDescription: "No package description",
    updatePlugin: "Update plugin",
    removePlugin: "Remove plugin",
    version: "Version",
    source: "Source",
    state: "State",
    bundleEnabled: "Enabled in bundle",
    managedDependency: "Managed dependency",
    bundlePatch: "Bundle patch",
    clientPlatform: "Client platform",
    lifecycleScripts: "Lifecycle scripts",
    license: "License",
    repository: "Repository",
    homepage: "Homepage",
    warnings: "Warnings",
    yes: "Yes",
    no: "No",
    builtinBundle: "Built-in bundle",
    none: "None",
    selectPlugin: "Select a plugin to inspect its details.",
    noProfilesTitle: "No DeepSeek Harness profiles",
    noProfilesDescription:
      "Install a plugin into a new profile. The official dsh CLI creates and reconciles the profile.",
    installTitle: "Install DeepSeek Harness plugin",
    installDescription: "Registry and GitHub package sources are supported.",
    profileName: "Profile name",
    packageSource: "Package source",
    riskAcknowledgement:
      "I understand that package lifecycle scripts may run during installation.",
    install: "Install",
    removeTitle: "Remove plugin permanently?",
    removeDescription:
      "{{plugin}} will be removed from this profile and its bundle list.",
    updateTitle: "Update plugin?",
    updateDescription:
      "The latest allowed version of {{plugin}} will be installed. Package scripts may run.",
    remove: "Remove",
    update: "Update",
    operationComplete: "DeepSeek Harness profile updated.",
    operationFailed: "The DeepSeek Harness operation failed.",
    status: { installed: "Installed", missing: "Missing", invalid: "Invalid" },
    errors: {
      "agent-unsupported":
        "This Agent is not supported by the Harness adapter.",
      "cli-not-found": "The dsh CLI was not found.",
      "profile-name-invalid": "The profile name is invalid.",
      "profile-not-found": "The profile was not found.",
      "profile-invalid": "The profile manifest is invalid.",
      "package-spec-invalid":
        "Use a registry package or GitHub package source.",
      "package-name-invalid": "The package name is invalid.",
      "risk-acknowledgement-required":
        "Acknowledge the lifecycle-script risk first.",
      "plugin-not-managed": "Only direct profile dependencies can be changed.",
      timeout: "The dsh command timed out.",
      "output-limit": "The dsh command exceeded its output limit.",
      "command-failed": "The dsh command failed.",
    },
  },
};

const zh = {
  deepseekHarness: {
    ...en.deepseekHarness,
    loading: "正在加载 DeepSeek Harness 配置...",
    loadFailed: "无法加载 DeepSeek Harness 配置。",
    noProfile: "暂无配置",
    selectProfile: "选择配置",
    refresh: "刷新",
    installPlugin: "安装插件",
    cliUnavailable:
      "未找到 dsh CLI。当前可以查看配置，但安装、更新和删除插件需要官方 CLI。",
    pluginList: "配置中的插件",
    profilesPath: "配置目录",
    emptyPlugins: "此配置尚未声明插件。",
    noDescription: "暂无包描述",
    updatePlugin: "更新插件",
    removePlugin: "删除插件",
    version: "版本",
    source: "来源",
    state: "状态",
    bundleEnabled: "已在 Bundle 启用",
    managedDependency: "可管理的直接依赖",
    bundlePatch: "Bundle 补丁",
    clientPlatform: "客户端平台",
    lifecycleScripts: "生命周期脚本",
    license: "许可证",
    repository: "代码仓库",
    homepage: "主页",
    warnings: "警告",
    yes: "是",
    no: "否",
    builtinBundle: "内置 Bundle",
    none: "无",
    selectPlugin: "选择一个插件查看详细信息。",
    noProfilesTitle: "暂无 DeepSeek Harness 配置",
    noProfilesDescription:
      "向新配置安装一个插件，官方 dsh CLI 会创建配置并校准 Bundle 列表。",
    installTitle: "安装 DeepSeek Harness 插件",
    installDescription: "支持 npm Registry 包名和 GitHub 包来源。",
    profileName: "配置名称",
    packageSource: "包来源",
    riskAcknowledgement: "我了解安装时可能执行包的生命周期脚本。",
    install: "安装",
    removeTitle: "永久删除插件？",
    removeDescription: "将从当前配置及 Bundle 列表中删除 {{plugin}}。",
    updateTitle: "更新插件？",
    updateDescription:
      "将安装 {{plugin}} 允许范围内的最新版本，期间可能执行包脚本。",
    remove: "删除",
    update: "更新",
    operationComplete: "DeepSeek Harness 配置已更新。",
    operationFailed: "DeepSeek Harness 操作失败。",
    status: { installed: "已安装", missing: "缺失", invalid: "无效" },
    errors: {
      "agent-unsupported": "当前 Agent 不受 Harness 适配器支持。",
      "cli-not-found": "未找到 dsh CLI。",
      "profile-name-invalid": "配置名称无效。",
      "profile-not-found": "未找到配置。",
      "profile-invalid": "配置清单无效。",
      "package-spec-invalid": "请填写 Registry 包名或 GitHub 包来源。",
      "package-name-invalid": "包名无效。",
      "risk-acknowledgement-required": "请先确认生命周期脚本风险。",
      "plugin-not-managed": "只能修改当前配置的直接依赖。",
      timeout: "dsh 命令执行超时。",
      "output-limit": "dsh 命令输出超过安全上限。",
      "command-failed": "dsh 命令执行失败。",
    },
  },
};

export const agentDeepSeekHarnessMessages = {
  en,
  zh,
}

export type AgentDeepSeekHarnessLocale =
  keyof typeof agentDeepSeekHarnessMessages;

export function withAgentDeepSeekHarnessMessages<T extends { agents: object }>(
  locale: AgentDeepSeekHarnessLocale,
  messages: T,
): T & {
  agents: T["agents"] &
    (typeof agentDeepSeekHarnessMessages)[AgentDeepSeekHarnessLocale];
} {
  return {
    ...messages,
    agents: {
      ...messages.agents,
      ...agentDeepSeekHarnessMessages[locale],
    },
  };
}
