import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { installWindowMocks } from "../../helpers/window";
import type { Skill } from "@agentshub/shared/types";
import { SkillManager } from "../../../src/renderer/components/skill/SkillManager";

const useSkillStoreMock = vi.fn();
const useSettingsStoreMock = vi.fn();
const useToastMock = vi.fn();
const useSkillPlatformMock = vi.fn();

vi.mock("../../../src/renderer/stores/skill.store", () => ({
  useSkillStore: (selector: (state: Record<string, unknown>) => unknown) =>
    useSkillStoreMock(selector),
}));

vi.mock("../../../src/renderer/stores/settings.store", () => ({
  DEFAULT_SKILL_LIST_PAGE_SIZE: 10,
  SKILL_LIST_PAGE_SIZE_OPTIONS: [10, 25, 50, 100],
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    useSettingsStoreMock(selector),
}));

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => useToastMock(),
}));

vi.mock("../../../src/renderer/components/skill/use-skill-platform", () => ({
  useSkillPlatform: (...args: unknown[]) => useSkillPlatformMock(...args),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

function makeSkill(index: number): Skill {
  return {
    id: `skill-${index}`,
    name: `skill-${index}`,
    description: `Skill ${index}`,
    content: `# Skill ${index}`,
    instructions: `# Skill ${index}`,
    protocol_type: "skill",
    tags: [],
    is_favorite: false,
    currentVersion: 0,
    created_at: 1,
    updated_at: 1,
  };
}

function bindStoreSelector<TState extends Record<string, unknown>>(
  state: TState,
) {
  return (selector?: ((value: TState) => unknown) | undefined) =>
    typeof selector === "function" ? selector(state) : state;
}

describe("SkillManager back navigation keeps list scroll (overlay detail)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastMock.mockReturnValue({ showToast: vi.fn() });
    useSkillPlatformMock.mockReturnValue({
      availablePlatforms: [],
      batchInstall: vi.fn().mockResolvedValue({
        successCount: 0,
        totalCount: 0,
        failures: [],
        fallbacks: [],
      }),
      deselectAllPlatforms: vi.fn(),
      installProgress: null,
      installStatus: {},
      isBatchInstalling: false,
      selectedPlatforms: new Set<string>(),
      selectAllPlatforms: vi.fn(),
      togglePlatformSelection: vi.fn(),
      uninstallFromPlatform: vi.fn().mockResolvedValue(undefined),
      uninstalledPlatforms: [],
    });
    installWindowMocks({
      api: {
        skill: {
          getMdInstallStatusDetails: vi.fn().mockResolvedValue({}),
          fetchRemoteContent: vi.fn().mockResolvedValue("{}"),
          readLocalFiles: vi.fn().mockResolvedValue([]),
        },
        settings: {
          get: vi.fn().mockResolvedValue({
            device: { storeAutoSync: false, storeSyncCadence: "1d" },
          }),
        },
      },
    });
  });

  it("keeps the gallery scroll position across open detail and back", async () => {
    const selectSkill = vi.fn();
    // Mutable store state: flipping selectedSkillId re-renders the same
    // mounted tree, mirroring the Zustand update on card click / back.
    // 可变 store 状态：翻转 selectedSkillId 重渲染同一棵挂载树，等价于
    // 点击卡片/返回时的 Zustand 更新。
    const skillStoreState: Record<string, unknown> = {
      skills: Array.from({ length: 12 }, (_, index) => makeSkill(index)),
      skillUpdateStatuses: {},
      filterSourceKey: "all",
      setFilterSourceKey: vi.fn(),
      loadSkills: vi.fn().mockResolvedValue(undefined),
      loadRegistry: vi.fn().mockResolvedValue(undefined),
      deleteSkill: vi.fn().mockResolvedValue(undefined),
      toggleFavorite: vi.fn().mockResolvedValue(undefined),
      updateSkill: vi.fn().mockResolvedValue(undefined),
      syncSkillFromRepo: vi.fn().mockResolvedValue(null),
      isLoading: false,
      selectedSkillId: null,
      selectSkill,
      filterType: "all",
      searchQuery: "",
      viewMode: "gallery",
      galleryColumns: "auto",
      setViewMode: vi.fn(),
      setGalleryColumns: vi.fn(),
      storeView: "my-skills",
      setStoreView: vi.fn(),
      storeCategory: "all",
      setFilterType: vi.fn(),
      setStoreCategory: vi.fn(),
      storeSearchQuery: "",
      setStoreSearchQuery: vi.fn(),
      deployedSkillNames: new Set<string>(),
      loadDeployedStatus: vi.fn().mockResolvedValue(undefined),
      filterTags: [],
      installRegistrySkill: vi.fn().mockResolvedValue(undefined),
      getInstalledSkillSourceUpdateStatus: vi.fn().mockResolvedValue(null),
      updateInstalledSkillFromSource: vi.fn().mockResolvedValue(null),
      scanLocalPreview: vi.fn().mockResolvedValue([]),
      selectRegistrySkill: vi.fn(),
      selectedRegistrySlug: null,
      registrySkills: [],
      selectedStoreSourceId: "official",
      selectStoreSource: vi.fn(),
      customStoreSources: [],
      addCustomStoreSource: vi.fn(),
      removeCustomStoreSource: vi.fn(),
      toggleCustomStoreSource: vi.fn(),
      remoteStoreEntries: {},
      setRemoteStoreEntry: vi.fn(),
      importScannedSkills: vi.fn().mockResolvedValue({ importedCount: 0 }),
      translateContent: vi.fn().mockResolvedValue(undefined),
      projectScanState: {},
      scanProjectSkills: vi.fn().mockResolvedValue([]),
      getTranslationState: vi.fn().mockReturnValue({
        value: null,
        hasTranslation: false,
        isStale: false,
      }),
      getTranslation: vi.fn().mockReturnValue(null),
      clearTranslation: vi.fn(),
    };
    const settingsState = {
      customAgents: [],
      customAgentRootPaths: [],
      customSkillScanPaths: [],
      translationMode: "full",
      skillInstallMethod: "symlink",
      skillProjects: [],
      projectSkillImportModePreference: "copy",
      projectSkillImportPreferencesByProjectId: {},
      setProjectSkillImportModePreference: vi.fn(),
      setProjectSkillImportPreferences: vi.fn(),
      skillListPageSize: 10,
      setSkillListPageSize: vi.fn(),
      autoScanInstalledSkills: false,
      aiModels: [],
      updateSkillProject: vi.fn(),
    };
    useSkillStoreMock.mockImplementation(bindStoreSelector(skillStoreState));
    useSettingsStoreMock.mockImplementation(bindStoreSelector(settingsState));

    const view = render(<SkillManager />);

    const scrollContainer = await screen.findByTestId("skill-gallery-scroll");
    act(() => {
      scrollContainer.scrollTop = 600;
    });
    expect(scrollContainer.scrollTop).toBe(600);

    // Open the detail: the list must stay mounted under the overlay.
    // 打开详情：列表必须以覆盖层形式保留在挂载树下。
    act(() => {
      skillStoreState.selectedSkillId = "skill-3";
    });
    view.rerender(<SkillManager />);

    const detailOverlay = await waitFor(() =>
      screen.findByTestId("skill-gallery-scroll"),
    );
    expect(
      document.querySelector('[data-skill-view="detail-skill-3"]'),
    ).not.toBeNull();
    expect(scrollContainer.isConnected).toBe(true);
    expect(scrollContainer.scrollTop).toBe(600);

    // Back: the overlay disappears; the same scroll node keeps its offset.
    // 返回：覆盖层消失；同一个滚动节点保留滚动偏移。
    act(() => {
      skillStoreState.selectedSkillId = null;
    });
    view.rerender(<SkillManager />);

    expect(
      document.querySelector('[data-skill-view="detail-skill-3"]'),
    ).toBeNull();
    expect(screen.getByTestId("skill-gallery-scroll").scrollTop).toBe(600);
  });
});
