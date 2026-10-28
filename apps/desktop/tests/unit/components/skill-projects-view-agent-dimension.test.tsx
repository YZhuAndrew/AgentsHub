import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SkillProjectsView } from "../../../src/renderer/components/skill/SkillProjectsView";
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
    title,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    title: string;
  }) =>
    isOpen ? (
      <button type="button" onClick={onConfirm}>
        {title}
      </button>
    ) : null,
}));

vi.mock("../../../src/renderer/components/skill/SkillQuickInstall", () => ({
  SkillQuickInstall: ({ skill }: { skill: { id: string } | null }) =>
    skill ? <div data-testid="quick-install-open">{skill.id}</div> : null,
}));

vi.mock("../../../src/renderer/components/skill/SkillSmartViews", () => ({
  LazySkillBatchDeployDialog: ({
    skills,
  }: {
    skills: Array<{ id: string }>;
  }) => (
    <div data-testid="batch-deploy-open">
      {skills.map((skill) => skill.id).join(",")}
    </div>
  ),
}));

vi.mock("../../../src/renderer/components/skill/SkillFullDetailPage", () => ({
  SkillFullDetailPage: () => <div>project-detail-page</div>,
}));

function projectFixture() {
  return [
    {
      id: "project-1",
      name: "Novel",
      rootPath: "/tmp/novel",
      scanPaths: [],
      deployTargets: ["/tmp/novel/.agents/skills"],
      createdAt: 1,
      updatedAt: 1,
    },
  ];
}

function scanStateFixture() {
  return {
    "project-1": {
      scannedSkills: [
        {
          name: "novel-auditor",
          description: "Audit long-form fiction structure",
          author: "AgentsHub",
          tags: ["writing"],
          instructions: "# novel-auditor\n\nHelp audit fiction.",
          filePath: "/tmp/novel/.agents/skills/novel-auditor/SKILL.md",
          localPath: "/tmp/novel/.agents/skills/novel-auditor",
          platforms: ["claude"],
          installMode: "copy" as const,
        },
        {
          name: "novel-builder",
          description: "Build story arcs and chapter beats",
          author: "AgentsHub",
          tags: ["outline"],
          instructions: "# novel-builder\n\nBuild stories.",
          filePath: "/tmp/novel/.claude/skills/novel-builder/SKILL.md",
          localPath: "/tmp/novel/.claude/skills/novel-builder",
          platforms: ["claude"],
          installMode: "copy" as const,
        },
        {
          name: "novel-linker",
          description: "Symlinked shared skill",
          author: "AgentsHub",
          tags: ["shared"],
          instructions: "# novel-linker",
          directory_fingerprint: "fingerprint-linker",
          filePath: "/tmp/novel/.agents/skills/novel-linker/SKILL.md",
          localPath: "/tmp/novel/.agents/skills/novel-linker",
          platforms: ["claude"],
          installMode: "symlink" as const,
          symlinkTargetPath: "/library/novel-linker",
          isAgentsHubManagedLink: true,
        },
      ],
      isScanning: false,
      error: null,
    },
  };
}

function platformFixture(id: string, name: string) {
  return { id, name, skillsRelativePath: `~/agents/${id}/skills` };
}

function platformsFixture() {
  return [
    platformFixture("claude", "Claude Code"),
    platformFixture("codex", "Codex CLI"),
    platformFixture("gemini", "Gemini CLI"),
    platformFixture("qwen", "Qwen Work"),
    platformFixture("kimi", "Kimi CLI"),
  ];
}

/**
 * `installWindowMocks` replaces the whole window API object, so every call
 * must carry the full skill surface the view touches while rendering.
 */
function mockWindowSkillApi(skillOverrides: Record<string, unknown> = {}) {
  return installWindowMocks({
    api: {
      skill: {
        readLocalFileByPath: vi
          .fn()
          .mockResolvedValue({ content: "# hydrated" }),
        listLocalFilesByPath: vi.fn().mockResolvedValue([]),
        deleteLocalFileByPath: vi.fn().mockResolvedValue(undefined),
        getSupportedPlatforms: vi.fn().mockResolvedValue(platformsFixture()),
        export: vi.fn().mockResolvedValue("# skill md"),
        installMd: vi.fn().mockResolvedValue(undefined),
        installMdSymlink: vi.fn().mockResolvedValue(undefined),
        uninstallMd: vi.fn().mockResolvedValue(undefined),
        ...skillOverrides,
      },
    },
    electron: {
      openPath: vi.fn(),
    },
  });
}

function getCard(name: string): HTMLElement {
  const card = screen
    .getAllByTestId("project-skill-card")
    .find((entry) => within(entry).queryByText(name));
  expect(card, `expected a project card for ${name}`).toBeTruthy();
  return card!;
}

async function renderView() {
  render(<SkillProjectsView />);
  await screen.findByText("novel-linker");
}

function mockImport(
  importedSkills: Array<Record<string, unknown>>,
  options?: { failed?: Array<{ reason: string }> },
) {
  const importScannedSkills = vi.fn().mockResolvedValue({
    importedCount: importedSkills.length,
    importedSkills,
    failed: options?.failed ?? [],
    skipped: [],
  });
  useSkillStore.setState({
    importScannedSkills,
  } as Partial<ReturnType<typeof useSkillStore.getState>>);
  return importScannedSkills;
}

describe("SkillProjectsView agent dimension", () => {
  beforeEach(() => {
    showToastMock.mockReset();

    mockWindowSkillApi();

    useSettingsStore.setState({
      translationMode: "basic",
      skillInstallMethod: "copy",
      autoScanInstalledSkills: false,
      aiModels: [],
      skillPlatformOrder: [],
      disabledPlatformIds: [],
      skillProjects: projectFixture(),
      addSkillProject: vi.fn(),
      updateSkillProject: vi.fn(),
      removeSkillProject: vi.fn(),
    } as Partial<ReturnType<typeof useSettingsStore.getState>>);

    useSkillStore.setState({
      skills: [
        {
          id: "library-linker",
          name: "novel-linker",
          description: "Library copy of the shared skill",
          instructions: "# novel-linker",
          content: "# novel-linker",
          protocol_type: "skill",
          author: "AgentsHub",
          directory_fingerprint: "fingerprint-linker",
          local_repo_path: "/library/novel-linker",
          tags: ["shared"],
          is_favorite: false,
          created_at: 1,
          updated_at: 1,
        },
      ],
      selectedSkillId: null,
      searchQuery: "",
      selectedProjectId: "project-1",
      projectScanState: scanStateFixture(),
      scanProjectSkills: vi.fn().mockResolvedValue([]),
      selectProject: vi.fn(),
      selectSkill: vi.fn(),
      setStoreView: vi.fn(),
      loadDeployedStatus: vi.fn().mockResolvedValue(undefined),
      bumpSkillPlatformStatusVersion: vi.fn(),
      deployedPlatformsBySkillId: {
        "library-linker": { claude: true, codex: true, gemini: false },
      },
    } as Partial<ReturnType<typeof useSkillStore.getState>>);
  });

  it("renders a lit/dim agent toggle row on every card", async () => {
    await renderView();

    const managedToggles = within(getCard("novel-linker")).getByTestId(
      "project-skill-agent-toggles",
    );
    expect(
      within(managedToggles).getByTestId("project-agent-toggle-claude"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      within(managedToggles).getByTestId("project-agent-toggle-codex"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      within(managedToggles).getByTestId("project-agent-toggle-gemini"),
    ).toHaveAttribute("aria-pressed", "false");
    expect(
      within(managedToggles).getByTestId("project-agent-toggle-kimi"),
    ).toHaveAttribute("aria-pressed", "false");

    const unmanagedToggles = within(getCard("novel-auditor")).getByTestId(
      "project-skill-agent-toggles",
    );
    for (const platformId of ["claude", "codex", "gemini", "qwen", "kimi"]) {
      expect(
        within(unmanagedToggles).getByTestId(
          `project-agent-toggle-${platformId}`,
        ),
      ).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("undeploys a lit agent icon directly", async () => {
    const { api } = mockWindowSkillApi();

    await renderView();

    fireEvent.click(
      within(getCard("novel-linker")).getByTestId("project-agent-toggle-claude"),
    );

    await waitFor(() => {
      expect(api.skill.uninstallMd).toHaveBeenCalledWith(
        "library-linker",
        "claude",
      );
    });
    await waitFor(() => {
      expect(useSkillStore.getState().loadDeployedStatus).toHaveBeenCalledWith({
        force: true,
      });
    });
    expect(
      within(getCard("novel-linker")).queryByTestId("quick-install-open"),
    ).not.toBeInTheDocument();
  });

  it("deploys a dim agent icon of a managed skill directly", async () => {
    const { api } = mockWindowSkillApi();

    await renderView();

    fireEvent.click(
      within(getCard("novel-linker")).getByTestId("project-agent-toggle-gemini"),
    );

    await waitFor(() => {
      expect(api.skill.export).toHaveBeenCalledWith(
        "library-linker",
        "skillmd",
      );
      expect(api.skill.installMd).toHaveBeenCalledWith(
        "library-linker",
        "# skill md",
        "gemini",
        undefined,
      );
    });
    await waitFor(() => {
      expect(
        useSkillStore.getState().bumpSkillPlatformStatusVersion,
      ).toHaveBeenCalled();
    });
  });

  it("routes dirty deployment targets through the overwrite confirmation", async () => {
    const { api } = mockWindowSkillApi({
      installMd: vi
        .fn()
        .mockResolvedValueOnce({
          dirtyTarget: { targetPath: "/agents/gemini/skills/novel-linker" },
        })
        .mockResolvedValueOnce(undefined),
    });

    await renderView();

    fireEvent.click(
      within(getCard("novel-linker")).getByTestId("project-agent-toggle-gemini"),
    );

    await waitFor(() => {
      expect(api.skill.installMd).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(screen.getByText("skill.deployDirtyOverwriteTitle"));

    await waitFor(() => {
      expect(api.skill.installMd).toHaveBeenCalledTimes(2);
      expect(api.skill.installMd).toHaveBeenLastCalledWith(
        "library-linker",
        "# skill md",
        "gemini",
        { overwriteDirtyTarget: true },
      );
    });
  });

  it("imports and deploys to the clicked agent for an unmanaged skill", async () => {
    const importScannedSkills = mockImport([
      { id: "imported-1", name: "novel-auditor" },
    ]);
    const { api } = mockWindowSkillApi();

    await renderView();

    fireEvent.click(
      within(getCard("novel-auditor")).getByTestId(
        "project-agent-toggle-codex",
      ),
    );
    fireEvent.click(screen.getByText("Import and distribute"));

    await waitFor(() => {
      expect(importScannedSkills).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(api.skill.installMd).toHaveBeenCalledWith(
        "imported-1",
        "# skill md",
        "codex",
        undefined,
      );
    });
    expect(
      screen.queryByTestId("quick-install-open"),
    ).not.toBeInTheDocument();
  });

  it("filters the project skill list by agent distribution", async () => {
    await renderView();

    const filter = screen.getByTestId("project-skill-agent-filter");
    fireEvent.change(filter, { target: { value: "codex" } });
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(1);
    expect(screen.getByText("novel-linker")).toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "undeployed" } });
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(2);
    expect(screen.getByText("novel-auditor")).toBeInTheDocument();
    expect(screen.getByText("novel-builder")).toBeInTheDocument();
    expect(screen.queryByText("novel-linker")).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "all" } });
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(3);
  });

  it("imports an unmanaged skill and opens the agent picker after confirmation", async () => {
    const importScannedSkills = mockImport([
      { id: "imported-1", name: "novel-auditor" },
    ]);

    await renderView();

    fireEvent.click(
      within(getCard("novel-auditor")).getByTestId("project-skill-distribute"),
    );
    fireEvent.click(screen.getByText("Import and distribute"));

    await waitFor(() => {
      expect(importScannedSkills).toHaveBeenCalledTimes(1);
    });
    const [imported, , importMode] = importScannedSkills.mock.calls[0];
    expect(importMode).toBe("copy");
    expect(imported).toHaveLength(1);
    expect(imported[0]).toMatchObject({ name: "novel-auditor" });
    expect(
      screen.getByTestId("quick-install-open"),
    ).toHaveTextContent("imported-1");
  });

  it("keeps the agent picker closed when the pre-import fails", async () => {
    mockImport([], { failed: [{ reason: "boom" }] });

    await renderView();

    fireEvent.click(
      within(getCard("novel-auditor")).getByTestId("project-skill-distribute"),
    );
    fireEvent.click(screen.getByText("Import and distribute"));

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith("boom", "error");
    });
    expect(
      screen.queryByTestId("quick-install-open"),
    ).not.toBeInTheDocument();
  });

  it("batch distributes selected skills after importing the unmanaged ones", async () => {
    mockImport([{ id: "imported-1", name: "novel-auditor" }]);

    await renderView();

    fireEvent.click(within(getCard("novel-auditor")).getByRole("checkbox"));
    fireEvent.click(within(getCard("novel-linker")).getByRole("checkbox"));
    fireEvent.click(
      screen.getByTestId("skill-scan-batch-distribute"),
    );

    await waitFor(() => {
      expect(screen.getByTestId("batch-deploy-open")).toHaveTextContent(
        "library-linker,imported-1",
      );
    });
    expect(
      screen.queryByTestId("skill-scan-batch-bar"),
    ).not.toBeInTheDocument();
  });

  it("reports and skips skills that fail to import during batch distribute", async () => {
    mockImport([{ id: "imported-1", name: "novel-auditor" }], {
      failed: [{ reason: "duplicate name" }],
    });

    await renderView();

    fireEvent.click(within(getCard("novel-auditor")).getByRole("checkbox"));
    fireEvent.click(within(getCard("novel-builder")).getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("skill-scan-batch-distribute"));

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        "1 imported, 1 skipped",
        "warning",
      );
    });
    expect(screen.getByTestId("batch-deploy-open")).toHaveTextContent(
      "imported-1",
    );
  });

  it("opens no deploy dialog when every selected import fails", async () => {
    mockImport([], { failed: [{ reason: "disk full" }] });

    await renderView();

    fireEvent.click(within(getCard("novel-auditor")).getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("skill-scan-batch-distribute"));

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        "No selected skill could be imported for distribution.",
        "error",
      );
    });
    expect(
      screen.queryByTestId("batch-deploy-open"),
    ).not.toBeInTheDocument();
  });
});
