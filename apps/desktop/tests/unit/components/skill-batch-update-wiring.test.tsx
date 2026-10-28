import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFunction } from "i18next";

import { SkillManagerLibraryHeader } from "../../../src/renderer/components/skill/SkillManagerLibraryHeader";
import { useSkillManagerBulkActions } from "../../../src/renderer/components/skill/useSkillManagerBulkActions";
import { createSkillFixture } from "../../fixtures/skills";
import { renderWithI18n } from "../../helpers/i18n";

const showToastMock = vi.fn();

const storeState: {
  checkAllSkillUpdates: ReturnType<typeof vi.fn>;
} = {
  checkAllSkillUpdates: vi.fn(),
};

vi.mock("../../../src/renderer/stores/skill.store", () => ({
  useSkillStore: (selector: (state: typeof storeState) => unknown) =>
    selector(storeState),
}));

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

// Test t(): resolve the defaultValue argument so component fallback copy is
// asserted instead of i18n keys.
const identityT = ((_key: string, fallback?: unknown) => {
  if (typeof fallback === "string") return fallback;
  if (
    fallback &&
    typeof fallback === "object" &&
    "defaultValue" in (fallback as Record<string, unknown>)
  ) {
    return String((fallback as Record<string, unknown>).defaultValue);
  }
  return _key;
}) as unknown as TFunction;

type HeaderProps = Parameters<typeof SkillManagerLibraryHeader>[0];

function headerProps(overrides: Partial<HeaderProps> = {}): HeaderProps {
  return {
    activeSourceFilterKey: "all",
    allVisibleSelected: false,
    canDistribute: false,
    currentPage: 1,
    distributionStatsLabel: null,
    effectiveFilterType: "all",
    effectiveStoreView: "my-skills",
    filteredCount: 0,
    galleryColumnOptions: [],
    galleryColumns: "auto",
    hasActiveSourceFilter: false,
    headerSubtitle: "",
    headerTitle: "Skills",
    isDistributionView: false,
    isRefreshingLibrary: false,
    isSelectionMode: false,
    isCheckingAllUpdates: false,
    mySkillFilterOptions: [],
    onBatchDelete: vi.fn(),
    onBatchDeploy: vi.fn(),
    onBatchFavorite: vi.fn(),
    onBatchTags: vi.fn(),
    onBatchUpdateSelected: vi.fn(),
    onCheckAllUpdates: vi.fn(),
    onOpenUpdatesDialog: vi.fn(),
    onFilterChange: vi.fn(),
    onGalleryColumnsChange: vi.fn(),
    onRefresh: vi.fn(),
    onSelectAllVisible: vi.fn(),
    onSourceFilterChange: vi.fn(),
    onAuthorFilterChange: vi.fn(),
    onToggleSelectionMode: vi.fn(),
    onViewModeChange: vi.fn(),
    pageSize: 20,
    selectedCount: 0,
    selectedSkillsAreFavorites: false,
    sourceFilterOptions: [],
    authorFilterOptions: [],
    activeAuthorFilter: "all",
    t: identityT,
    totalPages: 1,
    totalSkillCount: 0,
    viewMode: "list",
    webSkillLibraryMode: false,
    updatesAvailableCount: 0,
    ...overrides,
  };
}

describe("SkillManagerLibraryHeader updates-available button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is hidden when no skills have updates", async () => {
    await renderWithI18n(
      <SkillManagerLibraryHeader {...headerProps()} />,
      { language: "en" },
    );
    expect(screen.queryByRole("button", { name: /Updates available/ })).toBeNull();
  });

  it("is hidden outside the my-skills view", async () => {
    await renderWithI18n(
      <SkillManagerLibraryHeader
        {...headerProps({ effectiveStoreView: "store", updatesAvailableCount: 3 })}
      />,
      { language: "en" },
    );
    expect(screen.queryByRole("button", { name: /Updates available/ })).toBeNull();
  });

  it("opens the batch update dialog when clicked", async () => {
    const onOpenUpdatesDialog = vi.fn();
    await renderWithI18n(
      <SkillManagerLibraryHeader
        {...headerProps({ updatesAvailableCount: 2, onOpenUpdatesDialog })}
      />,
      { language: "en" },
    );
    fireEvent.click(screen.getByRole("button", { name: /Updates available/ }));
    expect(onOpenUpdatesDialog).toHaveBeenCalledTimes(1);
  });
});

describe("useSkillManagerBulkActions auto-open after check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens the update dialog when the check finds updates", async () => {
    storeState.checkAllSkillUpdates.mockResolvedValue({
      checked: 3,
      updated: 2,
      upToDate: 1,
      failed: 0,
    });

    const { result } = renderHook(() =>
      useSkillManagerBulkActions({
        baseFilteredSkills: [],
        selectedSkills: [],
        skillUpdateStatuses: {},
        t: identityT,
      }),
    );

    await act(async () => {
      await result.current.handleCheckAllUpdates();
    });

    expect(result.current.showBatchUpdateDialog).toBe(true);
    expect(result.current.batchUpdatePreselect).toBeUndefined();
    expect(showToastMock).toHaveBeenCalledTimes(1);
  });

  it("does not open the update dialog when everything is up to date", async () => {
    storeState.checkAllSkillUpdates.mockResolvedValue({
      checked: 3,
      updated: 0,
      upToDate: 3,
      failed: 0,
    });

    const { result } = renderHook(() =>
      useSkillManagerBulkActions({
        baseFilteredSkills: [],
        selectedSkills: [],
        skillUpdateStatuses: {},
        t: identityT,
      }),
    );

    await act(async () => {
      await result.current.handleCheckAllUpdates();
    });

    expect(result.current.showBatchUpdateDialog).toBe(false);
  });

  it("keeps surfacing check failures through the summary toast", async () => {
    storeState.checkAllSkillUpdates.mockResolvedValue({
      checked: 2,
      updated: 0,
      upToDate: 0,
      failed: 2,
    });

    const { result } = renderHook(() =>
      useSkillManagerBulkActions({
        baseFilteredSkills: [],
        selectedSkills: [],
        skillUpdateStatuses: {},
        t: identityT,
      }),
    );

    await act(async () => {
      await result.current.handleCheckAllUpdates();
    });

    expect(result.current.showBatchUpdateDialog).toBe(false);
    expect(showToastMock).toHaveBeenCalledWith(expect.any(String), "error");
  });

  it("preselects selected skills with a listable update status", () => {
    const { result } = renderHook(() =>
      useSkillManagerBulkActions({
        baseFilteredSkills: [],
        selectedSkills: [
          createSkillFixture({ id: "s1", name: "alpha" }),
          createSkillFixture({ id: "s2", name: "beta" }),
        ],
        skillUpdateStatuses: {
          s1: { status: "update-available" } as never,
          // s2 has no check result; s3 is listable but not selected
          s3: { status: "update-available" } as never,
        },
        t: identityT,
      }),
    );

    act(() => {
      result.current.openUpdatesDialogForSelection();
    });

    expect(result.current.showBatchUpdateDialog).toBe(true);
    expect(result.current.batchUpdatePreselect).toEqual(["s1"]);
  });
});
