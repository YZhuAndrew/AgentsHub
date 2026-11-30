import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useUIStore } from "../../../src/renderer/stores/ui.store";
import { SkillLibraryGate } from "../../../src/renderer/components/skill/SkillLibraryGate";
import { installWindowMocks } from "../../helpers/window";
import { renderWithI18n } from "../../helpers/i18n";

const libraryMock = vi.hoisted(() => ({
  getRoots: vi.fn(),
  addRoot: vi.fn(),
  removeRoot: vi.fn(),
  setDefaultRoot: vi.fn(),
  rescan: vi.fn(),
}));

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

describe("SkillLibraryGate", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    installWindowMocks({
      api: {
        skill: {
          library: libraryMock,
        },
      },
    });
    useUIStore.setState({ pendingSettingsSection: null });
  });

  it("shows the guide and routes to settings when no root is configured", async () => {
    libraryMock.getRoots.mockResolvedValue({ ok: true, roots: [] });

    await renderWithI18n(
      <SkillLibraryGate>
        <div>skill-list-content</div>
      </SkillLibraryGate>,
      { language: "zh" },
    );

    await waitFor(() => {
      expect(screen.getByText("尚未设置技能库目录")).toBeInTheDocument();
    });
    expect(screen.queryByText("skill-list-content")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "前往设置" }));
    await waitFor(() => {
      expect(useUIStore.getState().pendingSettingsSection).toBe("skill");
    });
  });

  it("renders the skill page when at least one root is configured", async () => {
    libraryMock.getRoots.mockResolvedValue({
      ok: true,
      roots: [
        { id: "lib_aaa1111111", path: "/Users/demo/skills", addedAt: "" },
      ],
    });

    await renderWithI18n(
      <SkillLibraryGate>
        <div>skill-list-content</div>
      </SkillLibraryGate>,
      { language: "zh" },
    );

    await waitFor(() => {
      expect(screen.getByText("skill-list-content")).toBeInTheDocument();
    });
    expect(screen.queryByText("尚未设置技能库目录")).not.toBeInTheDocument();
    expect(libraryMock.rescan).not.toHaveBeenCalled();
  });

  it("keeps the skill page visible while the first check is in flight", async () => {
    libraryMock.getRoots.mockReturnValue(
      new Promise(() => {
        /* never settles */
      }),
    );

    await renderWithI18n(
      <SkillLibraryGate>
        <div>skill-list-content</div>
      </SkillLibraryGate>,
      { language: "zh" },
    );

    expect(screen.getByText("skill-list-content")).toBeInTheDocument();
  });
});
