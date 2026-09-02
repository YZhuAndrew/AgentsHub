import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { WorkflowManager } from "../../../src/renderer/components/skill/WorkflowManager";
import { useWorkflowStore } from "../../../src/renderer/stores/workflow.store";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import type { Skill, SkillWorkflow } from "@agentshub/shared/types";

installWindowMocks();

function makeWorkflow(overrides: Partial<SkillWorkflow> = {}): SkillWorkflow {
  return {
    id: overrides.id ?? "wf-1",
    name: overrides.name ?? "写作流水线",
    description: overrides.description ?? null,
    iconEmoji: overrides.iconEmoji ?? null,
    sortOrder: 0,
    steps: overrides.steps ?? [],
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "skill-writer",
    name: overrides.name ?? "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

function getWorkflowApiMock() {
  const api = (window as unknown as { api: Record<string, unknown> }).api;
  api.workflow = {
    create: vi.fn(),
    update: vi.fn().mockImplementation(async (_id, params) =>
      makeWorkflow({ name: params.name ?? "写作流水线" }),
    ),
    delete: vi.fn().mockResolvedValue(true),
    getAll: vi.fn().mockResolvedValue([]),
    saveSteps: vi.fn().mockImplementation(async (_id, params) =>
      makeWorkflow({
        steps: params.steps.map(
          (step: { skillId: string | null; skillName: string; note: string | null }, i: number) => ({
            id: `s-${i}`,
            workflowId: "wf-1",
            skillId: step.skillId,
            skillName: step.skillName,
            position: i,
            note: step.note,
            createdAt: 1,
          }),
        ),
      }),
    ),
  };
  return api.workflow as Record<string, ReturnType<typeof vi.fn>>;
}

async function setupView(options: {
  workflows?: SkillWorkflow[];
  skills?: Skill[];
}) {
  useWorkflowStore.setState({
    workflows: options.workflows ?? [],
    isLoading: false,
    error: null,
    selectedWorkflowId: null,
  });
  useSkillStore.setState({ skills: options.skills ?? [] });
  return await renderWithI18n(<WorkflowManager />, { language: "zh" });
}

describe("WorkflowManager", () => {
  beforeEach(() => {
    localStorage.clear();
    getWorkflowApiMock();
  });

  it("renders the empty state when there are no workflows", async () => {
    await setupView({ workflows: [] });
    expect(screen.getByText("技能工作流")).toBeInTheDocument();
    expect(
      screen.getByText(/还没有工作流/),
    ).toBeInTheDocument();
  });

  it("lists workflows with step summaries and missing markers", async () => {
    await setupView({
      workflows: [
        makeWorkflow({
          steps: [
            {
              id: "s1",
              workflowId: "wf-1",
              skillId: null,
              skillName: "排版",
              position: 0,
              note: null,
              createdAt: 1,
            },
          ],
        }),
      ],
    });
    expect(screen.getByText("写作流水线")).toBeInTheDocument();
    expect(screen.getByText(/1 个步骤 · 1 个缺失/)).toBeInTheDocument();
  });

  it("creates a workflow and opens the editor", async () => {
    const api = getWorkflowApiMock();
    api.create.mockResolvedValue(makeWorkflow({ id: "wf-new", name: "新工作流 1" }));
    await setupView({ workflows: [] });

    fireEvent.click(screen.getByRole("button", { name: /新建工作流/ }));

    await waitFor(() => {
      expect(api.create).toHaveBeenCalledWith({ name: "新工作流 1" });
      expect(screen.getByText("编辑工作流")).toBeInTheDocument();
    });
  });

  it("saves metadata and steps from the editor", async () => {
    const api = getWorkflowApiMock();
    await setupView({
      workflows: [
        makeWorkflow({
          steps: [
            {
              id: "s1",
              workflowId: "wf-1",
              skillId: "skill-writer",
              skillName: "writer",
              position: 0,
              note: "初稿",
              createdAt: 1,
            },
          ],
        }),
      ],
      skills: [makeSkill()],
    });
    fireEvent.click(screen.getAllByRole("button", { name: "编辑" })[0]);

    await waitFor(() => {
      expect(screen.getByText("编辑工作流")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^保存$/ }));

    await waitFor(() => {
      expect(api.update).toHaveBeenCalledWith("wf-1", {
        name: "写作流水线",
        description: null,
        iconEmoji: null,
      });
      expect(api.saveSteps).toHaveBeenCalledWith("wf-1", {
        steps: [{ skillId: "skill-writer", skillName: "writer", note: "初稿" }],
      });
    });
  });

  it("opens the skill picker for a new step and assigns the picked skill", async () => {
    const api = getWorkflowApiMock();
    api.create.mockResolvedValue(makeWorkflow({ id: "wf-new", name: "新工作流 1" }));
    await setupView({ workflows: [], skills: [makeSkill()] });

    fireEvent.click(screen.getByRole("button", { name: /新建工作流/ }));
    await waitFor(() => {
      expect(screen.getByText("编辑工作流")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /添加步骤/ }));
    fireEvent.click(screen.getByText("未选择技能"));

    const search = screen.getByPlaceholderText("搜索技能…");
    fireEvent.change(search, { target: { value: "wri" } });
    fireEvent.click(screen.getByRole("button", { name: "writer" }));

    await waitFor(() => {
      expect(screen.getByText("writer")).toBeInTheDocument();
      expect(screen.queryByPlaceholderText("搜索技能…")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: /^保存$/ }));
    await waitFor(() => {
      expect(api.saveSteps).toHaveBeenCalledWith("wf-new", {
        steps: [{ skillId: "skill-writer", skillName: "writer", note: null }],
      });
    });
  });

  it("flags a step whose referenced skill is missing", async () => {
    await setupView({
      workflows: [
        makeWorkflow({
          steps: [
            {
              id: "s1",
              workflowId: "wf-1",
              skillId: "gone",
              skillName: "排版",
              position: 0,
              note: null,
              createdAt: 1,
            },
          ],
        }),
      ],
      skills: [makeSkill()],
    });
    fireEvent.click(screen.getAllByRole("button", { name: "编辑" })[0]);

    await waitFor(() => {
      expect(screen.getByText(/技能已缺失/)).toBeInTheDocument();
    });
    // The picker opens automatically for the missing step
    expect(
      screen.getByPlaceholderText(/搜索技能/),
    ).toBeInTheDocument();
  });

  it("copies the playbook to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    await setupView({
      workflows: [
        makeWorkflow({
          steps: [
            {
              id: "s1",
              workflowId: "wf-1",
              skillId: null,
              skillName: "writer",
              position: 0,
              note: null,
              createdAt: 1,
            },
          ],
        }),
      ],
    });
    fireEvent.click(screen.getAllByRole("button", { name: "编辑" })[0]);

    await waitFor(() => {
      expect(screen.getByText("编辑工作流")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /复制剧本/ }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const markdown = writeText.mock.calls[0][0] as string;
    expect(markdown).toContain("# 写作流水线");
    expect(markdown).toContain("## 步骤 1：writer");
  });
});
