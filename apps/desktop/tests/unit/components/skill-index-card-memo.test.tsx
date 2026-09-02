import { describe, expect, it, vi } from "vitest";

import { createSkillFixture } from "../../fixtures/skills";
import { renderWithI18n } from "../../helpers/i18n";

let categoryCallCount = 0;

vi.mock(
  "../../../src/renderer/services/skill-category-index",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("../../../src/renderer/services/skill-category-index")
      >();
    return {
      ...actual,
      // The card derives category chips on every render; counting calls to
      // this helper observes whether the memoized card actually re-rendered.
      getSkillAnalysisCategories: (
        ...args: Parameters<typeof actual.getSkillAnalysisCategories>
      ) => {
        categoryCallCount += 1;
        return actual.getSkillAnalysisCategories(...args);
      },
    };
  },
);

describe("SkillIndexCard memoization", () => {
  it("skips re-render for identical props and re-renders when the skill object changes", async () => {
    const { SkillIndexCard } =
      await import("../../../src/renderer/components/skill/SkillIndexView");
    const onOpen = vi.fn();
    const onEdit = vi.fn();

    const skill = createSkillFixture({
      id: "skill-index-card",
      name: "Index Card",
    });

    categoryCallCount = 0;
    const view = await renderWithI18n(
      <SkillIndexCard skill={skill} onOpen={onOpen} onEdit={onEdit} />,
      { language: "en" },
    );
    expect(categoryCallCount).toBe(1);

    // Store writes that rebuild the skills array but keep this skill's
    // object identity (favorite toggles on other skills, analysis progress)
    // must not re-render the card.
    await view.rerender(
      <SkillIndexCard skill={skill} onOpen={onOpen} onEdit={onEdit} />,
    );
    expect(categoryCallCount).toBe(1);

    // A changed skill object (new analysis summary) must re-render.
    const updatedSkill = {
      ...skill,
      ai_analysis_summary: "Refreshed summary",
    };
    await view.rerender(
      <SkillIndexCard skill={updatedSkill} onOpen={onOpen} onEdit={onEdit} />,
    );
    expect(categoryCallCount).toBe(2);
    expect(
      view.container.querySelector(".line-clamp-2")?.textContent,
    ).toContain("Refreshed summary");
  });
});
