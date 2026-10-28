import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AgentUsageQuota,
  ManagedAgentSummary,
} from "@agentshub/shared/types";
import { AgentOverviewPanel } from "../../../src/renderer/components/agent/AgentOverviewPanel";
import { useMcpStore } from "../../../src/renderer/stores/mcp.store";
import { useRulesStore } from "../../../src/renderer/stores/rules.store";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import {
  createScannedSkillFixture,
  createSkillFixture,
} from "../../fixtures/skills";
import { renderWithI18n as renderWithI18nBase } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";

function renderWithI18n(ui: ReactElement) {
  return renderWithI18nBase(ui, { settleAsyncEffects: true });
}

const originalStoreActions = {
  loadSkills: useSkillStore.getState().loadSkills,
  scanAgentPlatformSkills: useSkillStore.getState().scanAgentPlatformSkills,
  loadMcpTargetInventory: useMcpStore.getState().loadTargetInventory,
  loadRules: useRulesStore.getState().loadFiles,
};

function createDeferred(): {
  promise: Promise<void>;
  resolve: () => void;
} {
  let resolve!: () => void;
  const promise = new Promise<void>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

const claudeAgent: ManagedAgentSummary = {
  id: "claude",
  name: "Claude Code",
  icon: "Sparkles",
  isCustom: false,
  isConfigured: true,
  isDetected: true,
  isPinned: false,
  status: "installed",
  paths: {
    root: "~/.claude",
    skills: "~/.claude/skills",
    mcp: "~/.claude.json",
    plugins: "~/.claude/plugins",
    rules: "~/.claude/CLAUDE.md",
    configFiles: ["~/.claude/settings.json"],
    configFileRelativePaths: ["settings.json"],
  },
  capabilities: {
    overview: { status: "supported" },
    provider: { status: "partial", reason: "model-config-only" },
    appearance: {
      status: "unsupported",
      reason: "appearance-adapter-unavailable",
    },
    assets: { status: "partial", reason: "asset-paths-only" },
    configFiles: { status: "partial", reason: "direct-file-editing" },
    sessions: { status: "supported" },
    usage: { status: "supported" },
    maintenance: { status: "partial", reason: "refresh-and-settings" },
  },
};

const clineAgent: ManagedAgentSummary = {
  id: "cline",
  name: "Cline",
  icon: "Terminal",
  isCustom: false,
  isConfigured: false,
  isDetected: false,
  isPinned: false,
  status: "not-detected",
  paths: {
    root: "~/.cline",
    skills: "~/.cline/skills",
    configFiles: [],
    configFileRelativePaths: [],
  },
  capabilities: {
    overview: { status: "supported" },
    provider: { status: "planned", reason: "adapter-pending" },
    appearance: {
      status: "unsupported",
      reason: "appearance-adapter-unavailable",
    },
    assets: { status: "partial", reason: "asset-paths-only" },
    configFiles: { status: "unsupported", reason: "no-verified-config-path" },
    sessions: { status: "planned", reason: "adapter-pending" },
    usage: { status: "planned", reason: "adapter-pending" },
    maintenance: { status: "partial", reason: "refresh-and-settings" },
  },
};

const codexAgent: ManagedAgentSummary = {
  id: "codex",
  name: "Codex CLI",
  icon: "Terminal",
  isCustom: false,
  isConfigured: true,
  isDetected: true,
  isPinned: false,
  status: "installed",
  paths: {
    root: "~/.codex",
    skills: "~/.codex/skills",
    configFiles: ["~/.codex/config.toml"],
    configFileRelativePaths: ["config.toml"],
  },
  capabilities: {
    overview: { status: "supported" },
    provider: { status: "partial", reason: "model-config-only" },
    appearance: { status: "supported" },
    assets: { status: "partial", reason: "asset-paths-only" },
    configFiles: { status: "partial", reason: "direct-file-editing" },
    sessions: { status: "planned", reason: "adapter-pending" },
    usage: { status: "supported" },
    maintenance: { status: "partial", reason: "refresh-and-settings" },
  },
};

function createQuota(
  overrides: Partial<AgentUsageQuota> = {},
): AgentUsageQuota {
  return {
    schemaVersion: 2,
    agentId: "claude",
    adapter: "claude-oauth-v1",
    status: "ok",
    source: "provider",
    metrics: [
      {
        id: "fiveHour",
        label: "5-hour window",
        scope: { kind: "account" },
        period: { kind: "rolling", durationSeconds: 18_000 },
        value: { kind: "percentage", remainingPercent: 57.6 },
        resetsAt: Date.now() + (2 * 60 + 5) * 60_000,
      },
      {
        id: "sevenDay",
        label: "7-day window",
        scope: { kind: "account" },
        period: { kind: "rolling", durationSeconds: 604_800 },
        value: { kind: "percentage", remainingPercent: 82 },
        resetsAt: Date.now() + 3 * 24 * 3_600_000,
      },
    ],
    plan: "claude-pro",
    fetchedAt: Date.now(),
    ...overrides,
  };
}

function seedStores() {
  useSkillStore.setState({
    isLoading: false,
    skills: [
      createSkillFixture({ local_repo_path: "/Users/demo/skills/write" }),
    ],
    agentScanState: {
      claude: {
        result: {
          platform: null as never,
          skillsDir: "~/.claude/skills",
          scannedSkills: [
            {
              ...createScannedSkillFixture({
                localPath: "/Users/demo/skills/write",
              }),
              installMode: "copy" as const,
              platformSkillPath: "~/.claude/skills/write",
            },
            {
              ...createScannedSkillFixture({
                name: "ext-one",
                localPath: "~/.claude/skills/ext-one",
              }),
              installMode: "copy" as const,
              platformSkillPath: "~/.claude/skills/ext-one",
            },
            {
              ...createScannedSkillFixture({
                name: "ext-two",
                localPath: "~/.claude/skills/ext-two",
              }),
              installMode: "copy" as const,
              platformSkillPath: "~/.claude/skills/ext-two",
            },
          ],
        },
        isScanning: false,
      },
    },
    loadSkills: originalStoreActions.loadSkills,
    scanAgentPlatformSkills: originalStoreActions.scanAgentPlatformSkills,
  });
  useMcpStore.setState({
    library: {
      kind: "prompthub-mcp-library",
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      servers: [],
      bindings: [],
    },
    targetPresets: [
      {
        id: "preset-claude",
        target: "claude",
        scope: "global",
        label: "Claude Code",
        path: "~/.claude.json",
        platformId: "claude",
      },
    ],
    targetStatus: [
      {
        presetId: "preset-claude",
        path: "~/.claude.json",
        exists: true,
        serverNames: ["fs", "web"],
      },
    ],
    hasLoadedTargetInventory: true,
    isLoadingTargetInventory: false,
    targetInventoryError: null,
    loadTargetInventory: originalStoreActions.loadMcpTargetInventory,
  });
  useRulesStore.setState({
    hasLoadedFiles: true,
    files: [
      {
        id: "claude-global",
        platformId: "claude",
        platformName: "Claude Code",
        platformIcon: "Sparkles",
        platformDescription: "Global Claude rules",
        name: "CLAUDE.md",
        description: "Global Claude rules",
        path: "~/.claude/CLAUDE.md",
        exists: true,
        group: "assistant",
      },
    ],
    isLoading: false,
    error: null,
    loadFiles: originalStoreActions.loadRules,
  });
}

describe("AgentOverviewPanel", () => {
  beforeEach(() => {
    installWindowMocks();
    seedStores();
  });










  it("shows the custom provider guidance in the overview usage banner", async () => {
    window.api.agent.getUsage = vi.fn().mockResolvedValue(
      createQuota({
        status: "unavailable",
        errorCode: "custom-provider-active",
      }),
    );

    await renderWithI18n(
      <AgentOverviewPanel agent={codexAgent} onNavigate={vi.fn()} />,
    );

    const usageBanner = screen.getByRole("region", { name: "Usage" });
    expect(
      await within(usageBanner).findByText("Custom provider active"),
    ).toBeVisible();
    expect(
      within(usageBanner).getByText(/custom third-party endpoint/),
    ).toBeVisible();
    expect(
      within(usageBanner).queryByRole("button", { name: /retry/i }),
    ).not.toBeInTheDocument();
    expect(window.api.agent.getUsage).toHaveBeenCalledWith("codex");
  });

  it("shows the active third-party provider endpoint and model on the Codex provider cell", async () => {
    window.api.agent.getModelConfig = vi.fn().mockResolvedValue({
      agentId: "codex",
      adapter: "codex-toml-v1",
      status: "configured",
      model: "acme-fast",
      secondaryModel: null,
      fallbackModels: [],
      provider: "acme",
      endpoint: "https://acme.example.com/v1",
      availableModels: ["acme-fast"],
      credentialStatus: "platform-managed",
      sourceRelativePath: "config.toml",
      canSetModel: true,
      formattingMayChange: false,
    });
    await renderWithI18n(
      <AgentOverviewPanel agent={codexAgent} onNavigate={vi.fn()} />,
    );

    const providerCell = screen.getByRole("button", {
      name: /provider & model/i,
    });
    expect(
      await within(providerCell).findByText("https://acme.example.com/v1"),
    ).toBeVisible();
    expect(within(providerCell).getByText("acme-fast")).toBeVisible();
  });

  it("keeps the model and credential summary when OpenAI is the active Codex provider", async () => {
    window.api.agent.getModelConfig = vi.fn().mockResolvedValue({
      agentId: "codex",
      adapter: "codex-toml-v1",
      status: "configured",
      model: "gpt-5",
      secondaryModel: null,
      fallbackModels: [],
      provider: "openai",
      endpoint: null,
      availableModels: ["gpt-5"],
      credentialStatus: "platform-managed",
      sourceRelativePath: "config.toml",
      canSetModel: true,
      formattingMayChange: false,
    });
    await renderWithI18n(
      <AgentOverviewPanel agent={codexAgent} onNavigate={vi.fn()} />,
    );

    const providerCell = screen.getByRole("button", {
      name: /provider & model/i,
    });
    expect(await within(providerCell).findByText("gpt-5")).toBeVisible();
    expect(within(providerCell).getByText(/managed by agent/i)).toBeVisible();
  });

  it("shows the custom gateway endpoint and model on the Claude provider cell", async () => {
    window.api.agent.getModelConfig = vi.fn().mockResolvedValue({
      agentId: "claude",
      adapter: "claude-settings-v1",
      status: "configured",
      model: "opus[1m]",
      secondaryModel: null,
      fallbackModels: [],
      provider: "custom-gateway",
      endpoint: "https://api.krill-ai.com",
      availableModels: ["opus[1m]"],
      credentialStatus: "configured",
      sourceRelativePath: "settings.json",
      canSetModel: true,
      formattingMayChange: false,
    });

    await renderWithI18n(
      <AgentOverviewPanel agent={claudeAgent} onNavigate={vi.fn()} />,
    );

    const providerCell = screen.getByRole("button", {
      name: /provider & model/i,
    });
    expect(
      await within(providerCell).findByText("https://api.krill-ai.com"),
    ).toBeVisible();
    expect(within(providerCell).getByText("opus[1m]")).toBeVisible();
    expect(within(providerCell).queryByText(/managed by agent/i)).toBeNull();
  });

  it("no longer renders the capability grid below the paths list", async () => {
    await renderWithI18n(
      <AgentOverviewPanel agent={claudeAgent} onNavigate={vi.fn()} />,
    );

    expect(screen.getByRole("heading", { name: "Paths" })).toBeVisible();
    expect(screen.queryByText("Paths & capabilities")).toBeNull();
    expect(screen.queryByText("Assets")).toBeNull();
  });

  it("opens the row path in the file manager from the paths list", async () => {
    await renderWithI18n(
      <AgentOverviewPanel agent={claudeAgent} onNavigate={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Root folder" }));
    expect(window.electron.openPath).toHaveBeenCalledWith("~/.claude");

    fireEvent.click(screen.getByRole("button", { name: "Open Skills folder" }));
    expect(window.electron.openPath).toHaveBeenCalledWith("~/.claude/skills");
  });

  it("hides the open-folder button for paths that are not configured", async () => {
    await renderWithI18n(
      <AgentOverviewPanel
        agent={{ ...clineAgent, isDetected: true, status: "installed" }}
        onNavigate={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Open Root folder" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Open MCP folder" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open Rules folder" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open Plugins folder" }),
    ).toBeNull();
  });

  it("shows raw path details expanded by default", async () => {
    await renderWithI18n(
      <AgentOverviewPanel agent={claudeAgent} onNavigate={vi.fn()} />,
    );
    await screen.findByText("Usage unavailable");

    const summary = screen.getByText("Path details");
    const details = summary.closest("details");
    expect(details).not.toBeNull();
    expect(details).toHaveAttribute("open");
    expect(screen.getByText("~/.claude/skills")).toBeVisible();
    expect(screen.getByText("~/.claude/CLAUDE.md")).toBeVisible();
  });
});
