import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SkillListView } from "../../../src/renderer/components/skill/SkillListView";
import { renderWithI18n } from "../../helpers/i18n";
import type { Skill } from "@agentshub/shared/types";

function makeSkill(overrides: Partial<Skill>): Skill {
  return {
    id: "skill-1",
    name: "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    description: "a writer skill",
    ...overrides,
  } as Skill;
}

vi.mock("../../../src/renderer/components/skill/SkillCodeEditor", () => ({
  SkillCodeEditor: () => null,
}));

describe("SkillListView library state badge", () => {
  it("marks rows whose library directory is missing", async () => {
    await renderWithI18n(
      <SkillListView
        skills={[
          makeSkill({ library_state: "missing", library_path: "writer" }),
        ]}
        onQuickInstall={vi.fn()}
      />,
      { language: "zh" },
    );
    expect(screen.getAllByText("缺失").length).toBeGreaterThan(0);
  });

  it("marks rows whose library root is unavailable", async () => {
    await renderWithI18n(
      <SkillListView
        skills={[
          makeSkill({ library_state: "unavailable", library_path: "writer" }),
        ]}
        onQuickInstall={vi.fn()}
      />,
      { language: "zh" },
    );
    expect(screen.getAllByText("目录不可用").length).toBeGreaterThan(0);
  });

  it("shows no state badge for active rows", async () => {
    await renderWithI18n(
      <SkillListView
        skills={[makeSkill({ library_state: "active" })]}
        onQuickInstall={vi.fn()}
      />,
      { language: "zh" },
    );
    expect(screen.queryByText("缺失")).not.toBeInTheDocument();
    expect(screen.queryByText("目录不可用")).not.toBeInTheDocument();
  });
});
