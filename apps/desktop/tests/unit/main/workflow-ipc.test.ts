import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();

vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

type RegisteredHandlers = Record<string, (...args: unknown[]) => unknown>;

function createWorkflowDbMock() {
  return {
    createWorkflow: vi.fn(),
    updateWorkflow: vi.fn(),
    deleteWorkflow: vi.fn(),
    getAll: vi.fn(),
    saveSteps: vi.fn(),
  };
}

function createSkillDbMock() {
  return {
    getById: vi.fn(),
  };
}

async function setupWorkflowIpc() {
  vi.resetModules();
  handleMock.mockReset();
  const { registerWorkflowIPC } = await import(
    "../../../src/main/ipc/workflow.ipc"
  );
  const workflowDb = createWorkflowDbMock();
  const skillDb = createSkillDbMock();
  registerWorkflowIPC({ workflowDb, skillDb } as never);
  const handlers: RegisteredHandlers = {};
  for (const [channel, handler] of handleMock.mock.calls) {
    handlers[channel as string] = handler as (...args: unknown[]) => unknown;
  }
  return { handlers, workflowDb, skillDb };
}

describe("workflow IPC handlers", () => {
  let handlers: RegisteredHandlers;
  let workflowDb: ReturnType<typeof createWorkflowDbMock>;
  let skillDb: ReturnType<typeof createSkillDbMock>;

  beforeEach(async () => {
    ({ handlers, workflowDb, skillDb } = await setupWorkflowIpc());
  });

  describe("workflow:create", () => {
    it("rejects missing name and non-object params", async () => {
      await expect(handlers["workflow:create"]({}, null)).rejects.toThrow(
        "workflow:create requires a params object",
      );
      await expect(handlers["workflow:create"]({}, { description: "x" })).rejects.toThrow(
        "workflow:create requires a non-empty name field",
      );
      await expect(handlers["workflow:create"]({}, { name: "" })).rejects.toThrow(
        "workflow:create requires a non-empty name field",
      );
    });

    it("creates with trimmed metadata", async () => {
      workflowDb.createWorkflow.mockReturnValue({ id: "wf-1" });
      const result = await handlers["workflow:create"]({}, {
        name: "写作流水线",
        description: "d",
        iconEmoji: "✍️",
        sortOrder: 3,
      });
      expect(result).toEqual({ id: "wf-1" });
      expect(workflowDb.createWorkflow).toHaveBeenCalledWith({
        name: "写作流水线",
        description: "d",
        iconEmoji: "✍️",
        sortOrder: 3,
      });
    });
  });

  describe("workflow:update", () => {
    it("rejects an empty id and missing workflows", async () => {
      await expect(
        handlers["workflow:update"]({}, "", { name: "x" }),
      ).rejects.toThrow("workflow:update requires a non-empty workflow id");
      workflowDb.updateWorkflow.mockReturnValue(null);
      await expect(
        handlers["workflow:update"]({}, "missing", { name: "x" }),
      ).rejects.toThrow("Workflow not found: missing");
    });

    it("forwards validated updates", async () => {
      workflowDb.updateWorkflow.mockReturnValue({ id: "wf-1", name: "n" });
      const result = await handlers["workflow:update"]({}, "wf-1", {
        name: "  n  ",
        description: null,
        sortOrder: 1,
      });
      expect(result).toEqual({ id: "wf-1", name: "n" });
      expect(workflowDb.updateWorkflow).toHaveBeenCalledWith("wf-1", {
        name: "  n  ",
        description: null,
        sortOrder: 1,
      });
    });
  });

  describe("workflow:delete", () => {
    it("requires an id and forwards the delete", async () => {
      await expect(handlers["workflow:delete"]({}, null)).rejects.toThrow(
        "workflow:delete requires a non-empty workflow id",
      );
      workflowDb.deleteWorkflow.mockReturnValue(true);
      await expect(handlers["workflow:delete"]({}, "wf-1")).resolves.toBe(true);
    });
  });

  describe("workflow:getAll", () => {
    it("returns all workflows", async () => {
      workflowDb.getAll.mockReturnValue([{ id: "wf-1" }]);
      await expect(handlers["workflow:getAll"]()).resolves.toEqual([
        { id: "wf-1" },
      ]);
    });
  });

  describe("workflow:saveSteps", () => {
    it("rejects invalid payloads", async () => {
      await expect(
        handlers["workflow:saveSteps"]({}, "", { steps: [] }),
      ).rejects.toThrow("workflow:saveSteps requires a non-empty workflow id");
      await expect(
        handlers["workflow:saveSteps"]({}, "wf-1", null),
      ).rejects.toThrow("workflow:saveSteps requires a params object");
      await expect(
        handlers["workflow:saveSteps"]({}, "wf-1", { steps: "no" }),
      ).rejects.toThrow("workflow:saveSteps requires a steps array");
      await expect(
        handlers["workflow:saveSteps"]({}, "wf-1", {
          steps: [{ skillId: null, skillName: "" }],
        }),
      ).rejects.toThrow("requires a skillName snapshot");
    });

    it("nulls stale skill ids and keeps the snapshot name", async () => {
      skillDb.getById.mockImplementation((id: string) =>
        id === "live" ? { id, name: "live-skill" } : null,
      );
      workflowDb.saveSteps.mockReturnValue({ id: "wf-1", steps: [] });

      await handlers["workflow:saveSteps"]({}, "wf-1", {
        steps: [
          { skillId: "live", skillName: "" },
          { skillId: "stale", skillName: "kept-name" },
          { skillId: null, skillName: "manual" },
          { skillId: "live", skillName: "custom", note: "n" },
        ],
      });

      expect(workflowDb.saveSteps).toHaveBeenCalledWith("wf-1", [
        { skillId: "live", skillName: "live-skill", note: null },
        { skillId: null, skillName: "kept-name", note: null },
        { skillId: null, skillName: "manual", note: null },
        { skillId: "live", skillName: "custom", note: "n" },
      ]);
    });

    it("propagates the step cap as a channel error", async () => {
      await expect(
        handlers["workflow:saveSteps"]({}, "wf-1", {
          steps: Array.from({ length: 201 }, (_, i) => ({
            skillId: null,
            skillName: `s${i}`,
          })),
        }),
      ).rejects.toThrow("workflow:saveSteps exceeds the maximum of 200 steps");
    });
  });
});
