import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { SkillListView } from "../../../src/renderer/components/skill/SkillListView";
import {
  buildLibraryGitBadgeMap,
} from "../../../src/renderer/services/skill-library-git-update";
import { createSkillFixture } from "../../fixtures/skills";

vi.mock("../../../src/renderer/services/platform-visibility", () => ({
  filterEnabledPlatforms: vi.fn(() => []),
}));

function makeSkill(
  id: string,
  gitStatus: string,
  overrides: Record<string, unknown> = {},
) {
  return createSkillFixture({
    id,
    name: id,
    library_root_id: "root-1",
    repo_kind: "git",
    library_state: "active",
    git_status: gitStatus,
    ...overrides,
  });
}

describe("SkillListView library git badges", () => {
  it("renders update-available, local-modified and merge-required badges", async () => {
    installWindowMocks({
      api: {
        skill: {
          getSupportedPlatforms: vi.fn().mockResolvedValue([]),
          getMdInstallStatusBatch: vi.fn().mockResolvedValue({}),
        },
      },
    });
    const skills = [
      makeSkill(
        "skill-behind",
        JSON.stringify({
          branch: "main",
          headCommit: "a",
          ahead: 0,
          behind: 2,
          dirtyCount: 0,
        }),
      ),
      makeSkill(
        "skill-dirty",
        JSON.stringify({
          branch: "main",
          headCommit: "a",
          ahead: 0,
          behind: 0,
          dirtyCount: 1,
        }),
      ),
      makeSkill(
        "skill-diverged",
        JSON.stringify({
          branch: "main",
          headCommit: "a",
          ahead: 1,
          behind: 2,
          dirtyCount: 0,
        }),
      ),
    ];
    const { container } = await renderWithI18n(
      <SkillListView
        skills={skills}
        // Same composition the SkillManager runs: badges derive from the
        // persisted git_status column when no routed check exists.
        // 与 SkillManager 相同的组合：无路由检查时徽标来自持久化列。
        libraryGitBadges={buildLibraryGitBadgeMap(skills, {})}
      />,
      { language: "zh" },
    );

    // 有更新（behind）
    expect(screen.getByTestId("skill-row-status-skill-behind")).toHaveTextContent(
      "有可用更新",
    );
    // 有本地修改（dirty）
    expect(screen.getByTestId("skill-row-status-skill-dirty")).toHaveTextContent(
      "有本地修改",
    );
    // 需要合并（diverged）
    expect(
      screen.getByTestId("skill-row-status-skill-diverged"),
    ).toHaveTextContent("需要合并");
    void container;
  });

  it("shows no git badge for a clean synced checkout", async () => {
    installWindowMocks({
      api: {
        skill: {
          getSupportedPlatforms: vi.fn().mockResolvedValue([]),
          getMdInstallStatusBatch: vi.fn().mockResolvedValue({}),
        },
      },
    });
    const skills = [
      makeSkill(
        "skill-clean",
        JSON.stringify({
          branch: "main",
          headCommit: "a",
          ahead: 0,
          behind: 0,
          dirtyCount: 0,
        }),
      ),
    ];
    await renderWithI18n(
      <SkillListView
        skills={skills}
        libraryGitBadges={buildLibraryGitBadgeMap(skills, {})}
      />,
      { language: "zh" },
    );
    expect(
      screen.queryByTestId("skill-row-status-skill-clean"),
    ).toBeNull();
  });
});
