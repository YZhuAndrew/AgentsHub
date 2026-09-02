import { act, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SkillListView } from "../../../src/renderer/components/skill/SkillListView";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { createSkillFixture } from "../../fixtures/skills";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";

function resetStores() {
  useSkillStore.setState({
    selectedSkillId: null,
    selectSkill: vi.fn(),
    toggleFavorite: vi.fn(),
    filterType: "all",
    storeView: "my-skills",
  } as Partial<ReturnType<typeof useSkillStore.getState>>);
}

function installSkillWindowMocks() {
  installWindowMocks({
    api: {
      skill: {
        getSupportedPlatforms: vi.fn().mockResolvedValue([]),
        detectPlatforms: vi.fn().mockResolvedValue([]),
        getMdInstallStatusBatch: vi.fn().mockResolvedValue({}),
      },
    },
  });
}

describe("skill install status batch refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    installSkillWindowMocks();
  });

  it("does not refetch when the skills array identity churns with the same ids", async () => {
    const skillA = createSkillFixture({ id: "skill-a", name: "Alpha" });
    const skillB = createSkillFixture({ id: "skill-b", name: "Beta" });
    const batch = window.api.skill.getMdInstallStatusBatch as ReturnType<
      typeof vi.fn
    >;

    let view = await renderWithI18n(
      <SkillListView skills={[skillA, skillB]} onQuickInstall={vi.fn()} />,
      { language: "en" },
    );
    await waitFor(() => {
      expect(batch).toHaveBeenCalledTimes(1);
    });
    expect(batch).toHaveBeenCalledWith(["skill-a", "skill-b"]);

    // Favorite toggles, tag edits, and analysis writes replace the skills
    // array with fresh objects for the same ids; the fs scan must not rerun.
    await act(async () => {
      view.rerender(
        <SkillListView
          skills={[
            createSkillFixture({ id: "skill-a", name: "Alpha" }),
            createSkillFixture({ id: "skill-b", name: "Beta" }),
          ]}
          onQuickInstall={vi.fn()}
        />,
      );
    });
    await Promise.resolve();
    expect(batch).toHaveBeenCalledTimes(1);

    // Membership changes (import/delete) must still refetch.
    const skillC = createSkillFixture({ id: "skill-c", name: "Gamma" });
    await act(async () => {
      view.rerender(
        <SkillListView
          skills={[skillA, skillB, skillC]}
          onQuickInstall={vi.fn()}
        />,
      );
    });
    await waitFor(() => {
      expect(batch).toHaveBeenCalledTimes(2);
    });
    expect(batch).toHaveBeenLastCalledWith(["skill-a", "skill-b", "skill-c"]);

    // An install/uninstall completion bumps the store version and must
    // refetch even though membership is unchanged.
    await act(async () => {
      useSkillStore.getState().bumpSkillPlatformStatusVersion();
    });
    await waitFor(() => {
      expect(batch).toHaveBeenCalledTimes(3);
    });
    expect(batch).toHaveBeenLastCalledWith(["skill-a", "skill-b", "skill-c"]);
  });

  it("increments the platform status version on bump", () => {
    const before = useSkillStore.getState().skillPlatformStatusVersion;
    act(() => {
      useSkillStore.getState().bumpSkillPlatformStatusVersion();
    });
    expect(useSkillStore.getState().skillPlatformStatusVersion).toBe(
      before + 1,
    );
  });
});
