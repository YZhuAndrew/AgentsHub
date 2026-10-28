export const agentDefinitionMessages = {
  en: {
    definitions: "Definitions",
    definitionsPanel: {
      scope: { user: "User", project: "Project" },
      kind: { subagent: "SubAgents", command: "Commands" },
      project: "Project",
      search: "Search definitions",
      refresh: "Refresh",
      openFile: "Open file",
      status: { valid: "Valid", invalid: "Invalid", oversized: "Too large" },
      description: "Description",
      notDeclared: "Not declared",
      model: "Model",
      inherit: "Inherit",
      approvalMode: "Approval mode",
      tools: "Tools",
      disallowedTools: "Disallowed tools",
      none: "None",
      bodyExcluded:
        "Definition bodies stay in Qwen Code and are not copied into AgentsHub, backup, or sync.",
      warnings: {
        "file-too-large": "The file exceeds the safe preview size.",
        "invalid-frontmatter": "The YAML frontmatter is invalid.",
        "missing-body": "The Markdown body is empty.",
        "missing-name": "The SubAgent name is missing.",
        "missing-description": "The description is missing.",
        "invalid-metadata": "Some metadata fields are invalid.",
        "metadata-truncated": "Long metadata was truncated.",
        "sensitive-metadata-redacted": "Sensitive-looking metadata was hidden.",
      },
      noProjects: "Add a project before browsing project definitions.",
      loadFailed: "Definitions could not be loaded.",
      truncated:
        "The inventory reached its safety limit. Narrow the source or search locally.",
      list: "Definitions",
      empty: "No definitions match this view.",
      select: "Select a definition to inspect it.",
    },
  },
  zh: {
    definitions: "定义",
    definitionsPanel: {
      scope: { user: "用户级", project: "项目级" },
      kind: { subagent: "子 Agent", command: "命令" },
      project: "项目",
      search: "搜索定义",
      refresh: "刷新",
      openFile: "打开文件",
      status: { valid: "有效", invalid: "无效", oversized: "文件过大" },
      description: "描述",
      notDeclared: "未声明",
      model: "模型",
      inherit: "继承默认值",
      approvalMode: "审批模式",
      tools: "工具",
      disallowedTools: "禁用工具",
      none: "无",
      bodyExcluded:
        "定义正文保留在 Qwen Code 中，不会复制到 AgentsHub、备份或同步数据。",
      warnings: {
        "file-too-large": "文件超过安全预览大小。",
        "invalid-frontmatter": "YAML 前置元数据无效。",
        "missing-body": "Markdown 正文为空。",
        "missing-name": "缺少子 Agent 名称。",
        "missing-description": "缺少描述。",
        "invalid-metadata": "部分元数据字段无效。",
        "metadata-truncated": "过长的元数据已截断。",
        "sensitive-metadata-redacted": "疑似敏感的元数据已隐藏。",
      },
      noProjects: "请先添加项目，再浏览项目级定义。",
      loadFailed: "无法加载定义。",
      truncated: "定义数量已达到安全上限，请缩小来源范围或在本地搜索。",
      list: "定义",
      empty: "当前视图中没有匹配的定义。",
      select: "选择一个定义以查看详情。",
    },
  },
}

export type AgentDefinitionLocale = keyof typeof agentDefinitionMessages;

export function withAgentDefinitionMessages<T extends { agents: object }>(
  locale: AgentDefinitionLocale,
  messages: T,
): T & {
  agents: T["agents"] & (typeof agentDefinitionMessages)[AgentDefinitionLocale];
} {
  return {
    ...messages,
    agents: {
      ...messages.agents,
      ...agentDefinitionMessages[locale],
    },
  };
}
