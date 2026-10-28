import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Skill, SkillStoreSource } from "@agentshub/shared/types";

import { SkillRepoSyncList } from "../../../src/renderer/components/skill/SkillRepoSyncList";
import { renderWithI18n } from "../../helpers/i18n";

function makeSkill(overrides: Partial<Skill>): Skill {
  return {
    id: overrides.id ?? "skill-1",
    name: overrides.name ?? "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    description: "a writer skill",
    ...overrides,
  } as Skill;
}

const SOURCE: SkillStoreSource = {
  id: "gh-1",
  name: "me/skills",
  type: "git-repo",
  url: "https://github.com/me/skills",
  enabled: true,
  createdAt: 1,
  order: 0,
};

describe("SkillRepoSyncList", () => {
  it("renders per-source installed skills with status badges", async () => {
    await renderWithI18n(
      <SkillRepoSyncList
        groupedEntries={[
          {
            source: SOURCE,
            entries: [
              {
                skill: makeSkill({ id: "s-1", name: "writer" }),
                status: "local-modified",
                linkedLocal: false,
              },
              {
                skill: makeSkill({ id: "s-2", name: "reader" }),
                status: "up-to-date",
                linkedLocal: false,
              },
            ],
          },
        ]}
        isInFlight={() => false}
        onBrowseSource={vi.fn()}
        onPublish={vi.fn()}
      />,
      { language: "zh" },
    );

    expect(screen.getByText("me/skills")).toBeInTheDocument();
    expect(screen.getByText("本地有修改，可推送")).toBeInTheDocument();
    expect(screen.getByText("与远程一致")).toBeInTheDocument();
  });

  it("hides the publish action for linked-local skills", async () => {
    await renderWithI18n(
      <SkillRepoSyncList
        groupedEntries={[
          {
            source: SOURCE,
            entries: [
              {
                skill: makeSkill({ id: "s-1", name: "writer" }),
                status: null,
                linkedLocal: true,
              },
            ],
          },
        ]}
        isInFlight={() => false}
        onBrowseSource={vi.fn()}
        onPublish={vi.fn()}
      />,
      { language: "zh" },
    );

    expect(screen.getByText("外部目录")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /同步到仓库/ }),
    ).not.toBeInTheDocument();
  });

  it("wires publish and browse actions", async () => {
    const onPublish = vi.fn();
    const onBrowseSource = vi.fn();
    await renderWithI18n(
      <SkillRepoSyncList
        groupedEntries={[
          {
            source: SOURCE,
            entries: [
              {
                skill: makeSkill({ id: "s-1", name: "writer" }),
                status: "conflict",
                linkedLocal: false,
              },
            ],
          },
        ]}
        isInFlight={() => false}
        onBrowseSource={onBrowseSource}
        onPublish={onPublish}
      />,
      { language: "zh" },
    );

    fireEvent.click(screen.getByRole("button", { name: /同步到仓库/ }));
    expect(onPublish).toHaveBeenCalledWith("s-1");
    fireEvent.click(screen.getByRole("button", { name: /浏览技能/ }));
    expect(onBrowseSource).toHaveBeenCalledWith("gh-1");
  });

  it("disables publish while the skill is in flight", async () => {
    await renderWithI18n(
      <SkillRepoSyncList
        groupedEntries={[
          {
            source: SOURCE,
            entries: [
              {
                skill: makeSkill({ id: "s-1", name: "writer" }),
                status: "local-modified",
                linkedLocal: false,
              },
            ],
          },
        ]}
        isInFlight={() => true}
        onBrowseSource={vi.fn()}
        onPublish={vi.fn()}
      />,
      { language: "zh" },
    );
    expect(
      (screen.getByRole("button", { name: /同步到仓库/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("renders nothing when no source has installed skills", async () => {
    const { container } = await renderWithI18n(
      <SkillRepoSyncList
        groupedEntries={[{ source: SOURCE, entries: [] }]}
        isInFlight={() => false}
        onBrowseSource={vi.fn()}
        onPublish={vi.fn()}
      />,
      { language: "zh" },
    );
    expect(container).toBeEmptyDOMElement();
  });
});
