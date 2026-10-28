import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TFunction } from "i18next";

import { SkillStoreUpdateReviewDialog } from "../../../src/renderer/components/skill/SkillStoreUpdateReviewDialog";
import type { RegistrySkillUpdateCheck } from "../../../src/renderer/services/skill-store-update";

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const CHECK = {
  status: "update-available",
  skillId: "skill-1",
  registrySkill: { name: "demo", author: "yzhu" },
  installedSkill: { id: "skill-1", name: "demo" },
  remoteContent: "# remote",
} as unknown as RegistrySkillUpdateCheck;

function renderDialog(overrides: {
  isLoading?: boolean;
  progressLabel?: string | null;
}) {
  return render(
    <SkillStoreUpdateReviewDialog
      check={CHECK}
      overwriteLocalChanges={false}
      decisionMode
      isLoading={overrides.isLoading ?? true}
      progressLabel={
        "progressLabel" in overrides ? overrides.progressLabel : null
      }
      t={t}
      onClose={vi.fn()}
      onConfirm={vi.fn()}
    />,
  );
}

describe("SkillStoreUpdateReviewDialog progress label", () => {
  it("shows the live progress label next to the spinner while loading", () => {
    renderDialog({ isLoading: true, progressLabel: "Cloning repository… 42%" });
    expect(screen.getByText("Cloning repository… 42%")).toBeInTheDocument();
  });

  it("renders no progress label when none is provided", () => {
    renderDialog({ isLoading: true, progressLabel: null });
    expect(
      screen.queryByText(/Cloning repository/),
    ).not.toBeInTheDocument();
  });

  it("hides the progress label once loading finishes", () => {
    renderDialog({ isLoading: false, progressLabel: "Cloning repository… 42%" });
    expect(
      screen.queryByText("Cloning repository… 42%"),
    ).not.toBeInTheDocument();
  });
});
