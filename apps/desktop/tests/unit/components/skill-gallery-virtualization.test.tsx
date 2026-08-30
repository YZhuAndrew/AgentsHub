import { describe, expect, it, vi } from "vitest";
import type { TFunction } from "i18next";

import type { Skill } from "@agentshub/shared/types";
import { render, screen } from "@testing-library/react";

import { SkillManagerLibraryContent } from "../../../src/renderer/components/skill/SkillManagerLibraryContent";

function makeSkill(id: string): Skill {
  return {
    id,
    name: `skill-${id}`,
    title: `Skill ${id}`,
    protocol_type: "skill",
    tags: "[]",
    is_favorite: false,
  } as unknown as Skill;
}

function renderGallery(skills: Skill[]) {
  const baseProps = {
    currentPage: 1,
    distributedPlatformsBySkillId: new Map(),
    emptyStateHint: "hint",
    emptyStateTitle: "title",
    filteredSkills: skills,
    galleryColumns: "auto" as const,
    isSelectionMode: false,
    onAddTag: vi.fn(),
    onContextMenu: vi.fn(),
    onOpen: vi.fn(),
    onPageChange: vi.fn(),
    onPageSizeChange: vi.fn(),
    onQuickInstall: vi.fn(),
    onRequestDelete: vi.fn(),
    onToggleFavorite: vi.fn(),
    onToggleSelection: vi.fn(),
    pageSize: 100,
    selectedSkillIds: new Set<string>(),
    skillsWithStoreUpdates: new Set<string>(),
    totalPages: 1,
    viewMode: "gallery" as const,
    visiblePageNumbers: [1],
    visibleSkills: skills,
  };
  return render(
    <SkillManagerLibraryContent
      {...baseProps}
      t={
        ((key: string) => key) as unknown as TFunction
      }
    />,
  );
}

describe("SkillLibraryGallery virtualization", () => {
  it("renders every visible skill card inside the virtualized scroll container", () => {
    // jsdom's react-virtual mock renders all rows; containerWidth is 0 so the
    // gallery falls back to a single column with one row per skill.
    const skills = Array.from({ length: 7 }, (_, index) =>
      makeSkill(String(index + 1)),
    );
    renderGallery(skills);

    expect(
      screen.getByTestId("skill-gallery-scroll"),
    ).toBeInTheDocument();
    for (const skill of skills) {
      expect(
        screen.getByRole("button", {
          name: new RegExp(`View Details.*skill-${skill.id}`),
        }),
      ).toBeInTheDocument();
    }
  });

  it("renders the empty state instead of a grid when nothing matches", () => {
    renderGallery([]);

    expect(screen.getByText("title")).toBeInTheDocument();
    expect(
      screen.queryByTestId("skill-gallery-scroll"),
    ).not.toBeInTheDocument();
  });
});
