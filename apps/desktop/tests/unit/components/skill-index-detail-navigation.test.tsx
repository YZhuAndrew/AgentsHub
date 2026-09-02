import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Skill } from "@agentshub/shared/types";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

// Stub the heavy detail page; the test only asserts that it renders.
vi.mock("../../../src/renderer/components/skill/SkillFullDetailPage", () => ({
  SkillFullDetailPage: () => <div data-testid="skill-detail-overlay" />,
}));

import { SkillManager } from "../../../src/renderer/components/skill/SkillManager";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { installWindowMocks } from "../../helpers/window";

installWindowMocks();

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: "skill-1",
    name: "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

const fixtureSkill = makeSkill({ ai_analyzed_at: 1, ai_categories: ["写作"] });

function installSkillApi() {
  const api = (window as unknown as { api: Record<string, unknown> }).api;
  api.skill = {
    ...(api.skill as Record<string, unknown>),
    getAll: vi.fn().mockResolvedValue([fixtureSkill]),
    getMdInstallStatusBatch: vi.fn().mockResolvedValue({}),
    getSupportedPlatforms: vi.fn().mockResolvedValue([]),
    detectPlatforms: vi.fn().mockResolvedValue([]),
  };
}

/**
 * Regression: opening a skill's detail from the Skill Index must keep the
 * index view (storeView "index") alive with its local state, and backing
 * out must land on the index again — not on the my-skills list.
 */
describe("index → detail navigation", () => {
  beforeEach(() => {
    localStorage.clear();
    installSkillApi();
    useSettingsStore.setState({ aiModels: [] } as never);
    useSkillStore.setState({
      skills: [fixtureSkill],
      storeView: "index",
      selectedSkillId: null,
    });
  });

  it("opens the detail as an overlay and returns to the preserved index", async () => {
    render(<SkillManager />);

    // Expand the 写作 group and see the skill card
    fireEvent.click(await screen.findByText("写作"));
    const card = await screen.findByText("writer");

    // Type a search filter first so we can verify state preservation later.
    const search = screen.getByPlaceholderText(/搜索技能|Search skills/);
    fireEvent.change(search, { target: { value: "wri" } });
    expect(card).toBeInTheDocument();

    // Open the detail from the card
    fireEvent.click(screen.getByText("writer"));

    await waitFor(() => {
      expect(screen.getByTestId("skill-detail-overlay")).toBeInTheDocument();
    });
    // The view must still be "index" — the detail is an overlay, not a switch
    expect(useSkillStore.getState().storeView).toBe("index");
    // The index view stays mounted underneath the overlay
    expect(
      screen.getByPlaceholderText(/搜索技能|Search skills/) as HTMLInputElement,
    ).toHaveValue("wri");

    // Back out: selection cleared, index state intact
    await act(async () => {
      useSkillStore.getState().selectSkill(null);
    });
    await waitFor(() => {
      expect(screen.queryByTestId("skill-detail-overlay")).not.toBeInTheDocument();
    });
    expect(useSkillStore.getState().storeView).toBe("index");
    expect(
      screen.getByPlaceholderText(/搜索技能|Search skills/) as HTMLInputElement,
    ).toHaveValue("wri");
    expect(screen.getByText("writer")).toBeInTheDocument();
  });
});
