import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SkillAgentsView } from "../../../src/renderer/components/skill/SkillAgentsView";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { installWindowMocks } from "../../helpers/window";

const showToastMock = vi.fn();

const translate = (
  _key: string,
  fallback?: string | Record<string, unknown>,
  options?: Record<string, unknown>,
) => {
  if (typeof fallback === "string") {
    return fallback;
  }
  if (typeof fallback === "object" && fallback && "defaultValue" in fallback) {
    return String(fallback.defaultValue);
  }
  if (options && "defaultValue" in options) {
    return String(options.defaultValue);
  }
  return _key;
};

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();

  return {
    ...actual,
    useTranslation: () => ({
      t: translate,
      i18n: { language: "en" },
    }),
  };
});

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

vi.mock("../../../src/renderer/components/ui/Modal", () => ({
  Modal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div /> : null),
}));

vi.mock("../../../src/renderer/components/ui/ConfirmDialog", () => ({
  ConfirmDialog: ({
    isOpen,
    onConfirm,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
  }) =>
    isOpen ? (
      <button type="button" onClick={onConfirm}>
        confirm-uninstall
      </button>
    ) : null,
}));

vi.mock("../../../src/renderer/components/skill/SkillFileEditor", () => ({
  SkillFileEditor: ({ localPath }: { localPath?: string }) => (
    <div>file-editor:{localPath}</div>
  ),
}));

const claudePlatform = {
  id: "claude",
  name: "Claude Code",
  icon: "Sparkles",
  rootDir: {
    darwin: "~/.claude",
    win32: "%USERPROFILE%\\.claude",
    linux: "~/.claude",
  },
  skillsRelativePath: "skills",
};

function scanResult() {
  return {
    platform: claudePlatform,
    skillsDir: "/agents/claude/skills",
    scannedSkills: [
      {
        name: "copy-skill",
        description: "Copied skill",
        author: "AgentsHub",
        tags: ["copy"],
        instructions: "# Copy Skill",
        filePath: "/agents/claude/skills/copy-skill/SKILL.md",
        localPath: "/agents/claude/skills/copy-skill",
        platformSkillPath: "/agents/claude/skills/copy-skill",
        platforms: ["Claude Code"],
        installMode: "copy" as const,
      },
      {
        name: "linked-skill",
        description: "Linked skill",
        author: "AgentsHub",
        tags: ["symlink"],
        instructions: "# Linked Skill",
        directory_fingerprint: "fingerprint-linked",
        filePath: "/agents/claude/skills/linked-skill/SKILL.md",
        localPath: "/agents/claude/skills/linked-skill",
        platformSkillPath: "/agents/claude/skills/linked-skill",
        platforms: ["Claude Code"],
        installMode: "symlink" as const,
        symlinkTargetPath: "/external/feishu/skills/linked-skill",
        isAgentsHubManagedLink: false,
      },
    ],
  };
}

function getCard(name: string): HTMLElement {
  const card = screen
    .getAllByTestId("agent-skill-card")
    .find((entry) => within(entry).queryByText(name));
  expect(card, `expected an agent card for ${name}`).toBeTruthy();
  return card!;
}

async function renderView() {
  render(<SkillAgentsView />);
  await screen.findByText("copy-skill");
}

describe("SkillAgentsView batch selection and symlink info", () => {
  beforeEach(() => {
    showToastMock.mockReset();
    installWindowMocks({
      api: {
        skill: {
          getSupportedPlatforms: vi.fn().mockResolvedValue([claudePlatform]),
          detectPlatforms: vi.fn().mockResolvedValue(["claude"]),
          scanPlatformSkills: vi.fn().mockResolvedValue(scanResult()),
          uninstallPlatformSkill: vi.fn().mockResolvedValue(undefined),
          export: vi.fn().mockResolvedValue("# Library Skill"),
          readLocalFileByPath: vi
            .fn()
            .mockResolvedValue({ content: "# hydrated" }),
          installMd: vi.fn().mockResolvedValue(undefined),
          installMdSymlink: vi.fn().mockResolvedValue(undefined),
        },
      },
      electron: {
        openPath: vi.fn(),
      },
    });

    useSettingsStore.setState({
      skillInstallMethod: "symlink",
      skillPlatformOrder: ["claude"],
      disabledPlatformIds: [],
      projectSkillImportModePreference: "copy",
      projectSkillImportPreferencesByProjectId: {},
    } as Partial<ReturnType<typeof useSettingsStore.getState>>);

    useSkillStore.setState({
      skills: [
        {
          id: "library-linked",
          name: "linked-skill",
          description: "Managed linked skill",
          instructions: "# Linked Skill",
          content: "# Linked Skill",
          protocol_type: "skill",
          author: "AgentsHub",
          directory_fingerprint: "fingerprint-linked",
          local_repo_path: "/library/linked-skill",
          tags: ["library"],
          is_favorite: false,
          created_at: 1,
          updated_at: 1,
        },
      ],
      selectedSkillId: null,
      searchQuery: "",
      storeView: "agents",
      agentScanState: {
        claude: {
          result: scanResult(),
          isScanning: false,
          scannedAt: 1,
          error: null,
        },
      },
      selectSkill: vi.fn(),
      setStoreView: vi.fn(),
      importScannedSkills: vi.fn().mockResolvedValue({
        importedCount: 1,
        importedSkills: [],
        skipped: [],
        failed: [],
      }),
      loadDeployedStatus: vi.fn().mockResolvedValue(undefined),
    } as Partial<ReturnType<typeof useSkillStore.getState>>);
  });

  it("shows the symlink target on symlink cards only", async () => {
    await renderView();

    const linkedCard = getCard("linked-skill");
    expect(
      within(linkedCard).getByTestId("agent-skill-symlink-target"),
    ).toHaveTextContent(
      "Links to: /external/feishu/skills/linked-skill",
    );

    const copyCard = getCard("copy-skill");
    expect(
      within(copyCard).queryByTestId("agent-skill-symlink-target"),
    ).not.toBeInTheDocument();
  });

  it("selects cards individually and offers batch actions in the batch bar", async () => {
    await renderView();

    expect(screen.queryByTestId("skill-scan-batch-bar")).not.toBeInTheDocument();

    fireEvent.click(within(getCard("copy-skill")).getByRole("checkbox"));
    fireEvent.click(within(getCard("linked-skill")).getByRole("checkbox"));

    const batchBar = screen.getByTestId("skill-scan-batch-bar");
    expect(within(batchBar).getByText("已选 2 项")).toBeInTheDocument();
    expect(
      within(batchBar).getByTestId("skill-scan-batch-import"),
    ).not.toBeDisabled();
    expect(
      within(batchBar).getByTestId("skill-scan-batch-uninstall"),
    ).not.toBeDisabled();

    fireEvent.click(within(getCard("copy-skill")).getByRole("checkbox"));
    expect(
      within(screen.getByTestId("skill-scan-batch-bar")).getByText("已选 1 项"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("skill-scan-batch-bar")).getByTestId(
        "skill-scan-batch-import",
      ),
    ).toBeDisabled();
  });

  it("selects all visible skills and clears the selection", async () => {
    await renderView();

    fireEvent.click(within(getCard("copy-skill")).getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("skill-scan-batch-select-all"));

    expect(
      within(screen.getByTestId("skill-scan-batch-bar")).getByText("已选 2 项"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("skill-scan-batch-clear"));
    expect(
      screen.queryByTestId("skill-scan-batch-bar"),
    ).not.toBeInTheDocument();
  });

  it("batch imports only unmanaged selected skills and refreshes the scan", async () => {
    const importScannedSkills = vi.fn().mockResolvedValue({
      importedCount: 1,
      importedSkills: [],
      skipped: [],
      failed: [],
    });
    useSkillStore.setState({
      importScannedSkills,
    } as Partial<ReturnType<typeof useSkillStore.getState>>);
    const { api } = installWindowMocks({
      api: {
        skill: {
          getSupportedPlatforms: vi.fn().mockResolvedValue([claudePlatform]),
          detectPlatforms: vi.fn().mockResolvedValue(["claude"]),
          scanPlatformSkills: vi.fn().mockResolvedValue(scanResult()),
          readLocalFileByPath: vi
            .fn()
            .mockResolvedValue({ content: "# hydrated" }),
        },
      },
    });
    useSkillStore.setState({
      agentScanState: {
        claude: {
          result: scanResult(),
          isScanning: false,
          scannedAt: 1,
          error: null,
        },
      },
    } as Partial<ReturnType<typeof useSkillStore.getState>>);

    await renderView();

    fireEvent.click(within(getCard("copy-skill")).getByRole("checkbox"));
    fireEvent.click(within(getCard("linked-skill")).getByRole("checkbox"));
    fireEvent.click(
      within(screen.getByTestId("skill-scan-batch-bar")).getByTestId(
        "skill-scan-batch-import",
      ),
    );

    await waitFor(() => {
      expect(importScannedSkills).toHaveBeenCalledTimes(1);
    });
    const [importedSkills, , importMode] = importScannedSkills.mock.calls[0];
    expect(importMode).toBe("copy");
    expect(importedSkills).toHaveLength(1);
    expect(importedSkills[0]).toMatchObject({
      name: "copy-skill",
      localPath: "/agents/claude/skills/copy-skill",
    });
    await waitFor(() => {
      expect(api.skill.scanPlatformSkills).toHaveBeenCalledWith("claude");
    });
    expect(showToastMock).toHaveBeenCalledWith(
      "Imported 1 skill(s) to My Skills",
      "success",
    );
  });

  it("batch uninstalls selected non-builtin skills after confirmation", async () => {
    const { api } = installWindowMocks({
      api: {
        skill: {
          getSupportedPlatforms: vi.fn().mockResolvedValue([claudePlatform]),
          detectPlatforms: vi.fn().mockResolvedValue(["claude"]),
          scanPlatformSkills: vi.fn().mockResolvedValue(scanResult()),
          uninstallPlatformSkill: vi.fn().mockResolvedValue(undefined),
          readLocalFileByPath: vi
            .fn()
            .mockResolvedValue({ content: "# hydrated" }),
        },
      },
    });
    useSkillStore.setState({
      agentScanState: {
        claude: {
          result: scanResult(),
          isScanning: false,
          scannedAt: 1,
          error: null,
        },
      },
    } as Partial<ReturnType<typeof useSkillStore.getState>>);

    await renderView();

    fireEvent.click(within(getCard("copy-skill")).getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("skill-scan-batch-select-all"));
    fireEvent.click(
      within(screen.getByTestId("skill-scan-batch-bar")).getByTestId(
        "skill-scan-batch-uninstall",
      ),
    );
    fireEvent.click(screen.getByText("confirm-uninstall"));

    await waitFor(() => {
      expect(api.skill.uninstallPlatformSkill).toHaveBeenCalledWith(
        "claude",
        "/agents/claude/skills/copy-skill",
      );
      expect(api.skill.uninstallPlatformSkill).toHaveBeenCalledWith(
        "claude",
        "/agents/claude/skills/linked-skill",
      );
    });
    expect(api.skill.uninstallPlatformSkill).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(api.skill.scanPlatformSkills).toHaveBeenCalledWith("claude");
    });
    expect(showToastMock).toHaveBeenCalledWith(
      "Uninstalled 2 skill(s) from agent",
      "success",
    );
  });
});
