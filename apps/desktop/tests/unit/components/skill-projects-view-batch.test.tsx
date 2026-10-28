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
  }: {
    isOpen: boolean;
    onConfirm: () => void;
  }) =>
    isOpen ? (
      <button type="button" onClick={onConfirm}>
        confirm-remove
      </button>
    ) : null,
}));

vi.mock("../../../src/renderer/components/skill/SkillQuickInstall", () => ({
  SkillQuickInstall: () => null,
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

function getCard(name: string): HTMLElement {
  const card = screen
    .getAllByTestId("project-skill-card")
    .find((entry) => within(entry).queryByText(name));
  expect(card, `expected a project card for ${name}`).toBeTruthy();
  return card!;
}

async function renderView() {
  render(<SkillProjectsView />);
  await screen.findByText("novel-auditor");
}

describe("SkillProjectsView filters, batch actions, and path info", () => {
  beforeEach(() => {
    showToastMock.mockReset();

    installWindowMocks({
      api: {
        skill: {
          readLocalFileByPath: vi
            .fn()
            .mockResolvedValue({ content: "# hydrated" }),
          listLocalFilesByPath: vi.fn().mockResolvedValue([]),
          deleteLocalFileByPath: vi.fn().mockResolvedValue(undefined),
        },
      },
      electron: {
        openPath: vi.fn(),
      },
    });

    useSettingsStore.setState({
      translationMode: "basic",
      skillInstallMethod: "copy",
      autoScanInstalledSkills: false,
      aiModels: [],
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
      importScannedSkills: vi.fn().mockResolvedValue({
        importedCount: 1,
        importedSkills: [],
        failed: [],
        skipped: [],
      }),
      loadDeployedStatus: vi.fn().mockResolvedValue(undefined),
    } as Partial<ReturnType<typeof useSkillStore.getState>>);
  });

  it("shows filter pills with counts matching the scan status", async () => {
    await renderView();

    expect(screen.getByTestId("project-skill-filter-all")).toHaveTextContent(
      "3 skills",
    );
    expect(
      screen.getByTestId("project-skill-filter-managed"),
    ).toHaveTextContent("1 managed");
    expect(
      screen.getByTestId("project-skill-filter-unmanaged"),
    ).toHaveTextContent("2 unmanaged");
    expect(screen.getByTestId("project-skill-filter-copy")).toHaveTextContent(
      "0 copy",
    );
    expect(
      screen.getByTestId("project-skill-filter-symlink"),
    ).toHaveTextContent("1 symlink");
  });

  it("filters the project skill list by the selected pill", async () => {
    await renderView();

    fireEvent.click(screen.getByTestId("project-skill-filter-symlink"));
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(1);
    expect(screen.getByText("novel-linker")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("project-skill-filter-managed"));
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(1);
    expect(screen.getByText("novel-linker")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("project-skill-filter-unmanaged"));
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(2);
    expect(screen.getByText("novel-auditor")).toBeInTheDocument();
    expect(screen.getByText("novel-builder")).toBeInTheDocument();
    expect(screen.queryByText("novel-linker")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("project-skill-filter-all"));
    expect(screen.getAllByTestId("project-skill-card")).toHaveLength(3);
  });

  it("keeps the hidden source directory visible in project skill paths", async () => {
    await renderView();

    expect(
      within(getCard("novel-auditor")).getByText(
        ".../.agents/skills/novel-auditor",
      ),
    ).toBeInTheDocument();
    expect(
      within(getCard("novel-builder")).getByText(
        ".../.claude/skills/novel-builder",
      ),
    ).toBeInTheDocument();
  });

  it("shows the symlink target on managed symlink cards only", async () => {
    await renderView();

    expect(
      within(getCard("novel-linker")).getByTestId(
        "project-skill-symlink-target",
      ),
    ).toHaveTextContent("Links to: /library/novel-linker");
    expect(
      within(getCard("novel-auditor")).queryByTestId(
        "project-skill-symlink-target",
      ),
    ).not.toBeInTheDocument();
  });

  it("batch imports selected unmanaged skills and clears the selection", async () => {
    const importScannedSkills = vi.fn().mockResolvedValue({
      importedCount: 2,
      importedSkills: [],
      failed: [],
      skipped: [],
    });
    useSkillStore.setState({
      importScannedSkills,
    } as Partial<ReturnType<typeof useSkillStore.getState>>);

    await renderView();

    fireEvent.click(within(getCard("novel-auditor")).getByRole("checkbox"));
    fireEvent.click(within(getCard("novel-linker")).getByRole("checkbox"));

    const batchBar = screen.getByTestId("skill-scan-batch-bar");
    expect(within(batchBar).getByText("已选 2 项")).toBeInTheDocument();
    fireEvent.click(
      within(batchBar).getByTestId("skill-scan-batch-import"),
    );

    await waitFor(() => {
      expect(importScannedSkills).toHaveBeenCalledTimes(1);
    });
    const [importedSkills, , importMode] = importScannedSkills.mock.calls[0];
    expect(importMode).toBe("copy");
    expect(importedSkills).toHaveLength(1);
    expect(importedSkills[0]).toMatchObject({ name: "novel-auditor" });
    expect(showToastMock).toHaveBeenCalledWith(
      "Imported 2 skill(s) to My Skills",
      "success",
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId("skill-scan-batch-bar"),
      ).not.toBeInTheDocument();
    });
  });

  it("batch removes selected skills after confirmation and rescans the project", async () => {
    const scanProjectSkills = vi.fn().mockResolvedValue([]);
    useSkillStore.setState({
      scanProjectSkills,
    } as Partial<ReturnType<typeof useSkillStore.getState>>);
    const { api } = installWindowMocks({
      api: {
        skill: {
          readLocalFileByPath: vi
            .fn()
            .mockResolvedValue({ content: "# hydrated" }),
          listLocalFilesByPath: vi.fn().mockResolvedValue([]),
          deleteLocalFileByPath: vi.fn().mockResolvedValue(undefined),
        },
      },
    });

    await renderView();

    fireEvent.click(within(getCard("novel-auditor")).getByRole("checkbox"));
    fireEvent.click(within(getCard("novel-builder")).getByRole("checkbox"));
    fireEvent.click(
      within(screen.getByTestId("skill-scan-batch-bar")).getByTestId(
        "skill-scan-batch-remove",
      ),
    );
    fireEvent.click(screen.getByText("confirm-remove"));

    await waitFor(() => {
      expect(api.skill.deleteLocalFileByPath).toHaveBeenCalledWith(
        "/tmp/novel/.agents/skills/novel-auditor",
        ".",
      );
      expect(api.skill.deleteLocalFileByPath).toHaveBeenCalledWith(
        "/tmp/novel/.claude/skills/novel-builder",
        ".",
      );
    });
    expect(api.skill.deleteLocalFileByPath).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(scanProjectSkills).toHaveBeenCalled();
    });
    expect(showToastMock).toHaveBeenCalledWith(
      "Removed 2 skill(s) from project",
      "success",
    );
  });
});
