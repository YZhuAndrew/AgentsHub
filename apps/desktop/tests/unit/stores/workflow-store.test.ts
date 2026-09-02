import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useWorkflowStore } from "../../../src/renderer/stores/workflow.store";
import { installWindowMocks } from "../../helpers/window";
import type { SkillWorkflow } from "@agentshub/shared/types";

installWindowMocks();

function makeWorkflow(overrides: Partial<SkillWorkflow> = {}): SkillWorkflow {
  return {
    id: overrides.id ?? "wf-1",
    name: overrides.name ?? "写作流水线",
    description: null,
    iconEmoji: null,
    sortOrder: 0,
    steps: [],
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function getWorkflowApiMock() {
  const api = (window as unknown as { api: Record<string, unknown> }).api;
  api.workflow = {
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
    saveSteps: vi.fn(),
  };
  return api.workflow as Record<string, ReturnType<typeof vi.fn>>;
}

function resetStore() {
  useWorkflowStore.setState({
    workflows: [],
    isLoading: false,
    error: null,
    selectedWorkflowId: null,
  });
}

describe("workflow store", () => {
  beforeEach(() => {
    localStorage.clear();
    resetStore();
    getWorkflowApiMock();
  });

  it("loads workflows from the API", async () => {
    const api = getWorkflowApiMock();
    api.getAll.mockResolvedValue([makeWorkflow()]);
    await useWorkflowStore.getState().loadWorkflows();
    expect(useWorkflowStore.getState().workflows).toHaveLength(1);
    expect(useWorkflowStore.getState().isLoading).toBe(false);
  });

  it("records load errors", async () => {
    const api = getWorkflowApiMock();
    api.getAll.mockRejectedValue(new Error("workflow:getAll failed"));
    await useWorkflowStore.getState().loadWorkflows();
    expect(useWorkflowStore.getState().error).toBe("workflow:getAll failed");
  });

  it("creates a workflow and appends it", async () => {
    const api = getWorkflowApiMock();
    api.create.mockResolvedValue(makeWorkflow({ id: "wf-new", name: "新" }));
    const created = await useWorkflowStore
      .getState()
      .createWorkflow({ name: "新" });
    expect(created?.id).toBe("wf-new");
    expect(useWorkflowStore.getState().workflows).toHaveLength(1);
    expect(api.create).toHaveBeenCalledWith({ name: "新" });
  });

  it("deletes a workflow and clears selection", async () => {
    useWorkflowStore.setState({
      workflows: [makeWorkflow()],
      selectedWorkflowId: "wf-1",
    });
    const api = getWorkflowApiMock();
    api.delete.mockResolvedValue(true);
    await useWorkflowStore.getState().deleteWorkflow("wf-1");
    expect(useWorkflowStore.getState().workflows).toHaveLength(0);
    expect(useWorkflowStore.getState().selectedWorkflowId).toBeNull();
  });

  it("saves steps and patches the cached workflow", async () => {
    useWorkflowStore.setState({ workflows: [makeWorkflow()] });
    const api = getWorkflowApiMock();
    const updated = makeWorkflow({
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
    });
    api.saveSteps.mockResolvedValue(updated);
    await useWorkflowStore.getState().saveWorkflowSteps("wf-1", {
      steps: [{ skillId: null, skillName: "writer" }],
    });
    expect(useWorkflowStore.getState().workflows[0].steps).toHaveLength(1);
  });

  it("surfaces save errors and keeps state", async () => {
    useWorkflowStore.setState({ workflows: [makeWorkflow()] });
    const api = getWorkflowApiMock();
    api.saveSteps.mockRejectedValue(
      new Error("workflow:saveSteps exceeds the maximum of 200 steps"),
    );
    const result = await useWorkflowStore.getState().saveWorkflowSteps("wf-1", {
      steps: [],
    });
    expect(result).toBeNull();
    expect(useWorkflowStore.getState().error).toContain("maximum of 200 steps");
    expect(useWorkflowStore.getState().workflows[0].steps).toHaveLength(0);
  });
});
