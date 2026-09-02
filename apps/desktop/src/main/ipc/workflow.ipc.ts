import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import { MAX_WORKFLOW_STEPS } from "@agentshub/db";
import type {
  CreateWorkflowParams,
  SaveWorkflowStepsParams,
  UpdateWorkflowParams,
  WorkflowStepInput,
} from "@agentshub/shared/types";

import type { SkillDB } from "../database/skill";
import type { SkillWorkflowDB } from "../database/skill-workflow";

export interface WorkflowIPCContext {
  workflowDb: SkillWorkflowDB;
  skillDb: SkillDB;
}

function assertWorkflowId(id: unknown, channel: string): string {
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new Error(`${channel} requires a non-empty workflow id`);
  }
  return id;
}

function parseWorkflowMetadata(
  value: unknown,
  channel: string,
): CreateWorkflowParams | UpdateWorkflowParams {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${channel} requires a params object`);
  }
  const params = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  if (params.name !== undefined) {
    if (typeof params.name !== "string" || params.name.trim().length === 0) {
      throw new Error(`${channel} requires a non-empty name field`);
    }
    result.name = params.name;
  }
  if (params.description !== undefined) {
    if (params.description !== null && typeof params.description !== "string") {
      throw new Error(`${channel} description must be a string or null`);
    }
    result.description = params.description;
  }
  if (params.iconEmoji !== undefined) {
    if (params.iconEmoji !== null && typeof params.iconEmoji !== "string") {
      throw new Error(`${channel} iconEmoji must be a string or null`);
    }
    result.iconEmoji = params.iconEmoji;
  }
  if (params.sortOrder !== undefined) {
    if (typeof params.sortOrder !== "number" || !Number.isFinite(params.sortOrder)) {
      throw new Error(`${channel} sortOrder must be a finite number`);
    }
    result.sortOrder = params.sortOrder;
  }
  return result as CreateWorkflowParams | UpdateWorkflowParams;
}

/**
 * Resolve step references against the live skill library: a stale skillId
 * (skill deleted elsewhere) is nulled so the FK SET NULL semantics and the
 * name snapshot keep the chain intact instead of failing the save.
 */
function resolveStepInputs(
  skillDb: SkillDB,
  steps: unknown,
  channel: string,
): WorkflowStepInput[] {
  if (!Array.isArray(steps)) {
    throw new Error(`${channel} requires a steps array`);
  }
  if (steps.length > MAX_WORKFLOW_STEPS) {
    throw new Error(
      `${channel} exceeds the maximum of ${MAX_WORKFLOW_STEPS} steps`,
    );
  }
  return steps.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`${channel} step at index ${index} must be an object`);
    }
    const step = raw as Partial<WorkflowStepInput>;
    if (
      step.skillId !== null &&
      step.skillId !== undefined &&
      typeof step.skillId !== "string"
    ) {
      throw new Error(
        `${channel} step at index ${index} skillId must be a string or null`,
      );
    }
    if (step.note !== undefined && step.note !== null && typeof step.note !== "string") {
      throw new Error(
        `${channel} step at index ${index} note must be a string or null`,
      );
    }
    const skillId = step.skillId ?? null;
    let skillName =
      typeof step.skillName === "string" ? step.skillName.trim() : "";
    if (skillId) {
      const skill = skillDb.getById(skillId);
      if (!skill) {
        return {
          skillId: null,
          skillName: skillName || String(skillId),
          note: step.note ?? null,
        };
      }
      if (!skillName) skillName = skill.name;
    }
    if (!skillName) {
      throw new Error(
        `${channel} step at index ${index} requires a skillName snapshot`,
      );
    }
    return { skillId, skillName, note: step.note ?? null };
  });
}

/** Register the workflow CRUD IPC handlers. */
export function registerWorkflowIPC({
  workflowDb,
  skillDb,
}: WorkflowIPCContext): void {
  ipcMain.handle(IPC_CHANNELS.WORKFLOW_CREATE, async (_, params: unknown) => {
    const parsed = parseWorkflowMetadata(
      params,
      IPC_CHANNELS.WORKFLOW_CREATE,
    ) as CreateWorkflowParams;
    if (parsed.name === undefined) {
      throw new Error(
        `${IPC_CHANNELS.WORKFLOW_CREATE} requires a non-empty name field`,
      );
    }
    return workflowDb.createWorkflow(parsed);
  });

  ipcMain.handle(
    IPC_CHANNELS.WORKFLOW_UPDATE,
    async (_, id: unknown, params: unknown) => {
      const workflowId = assertWorkflowId(id, IPC_CHANNELS.WORKFLOW_UPDATE);
      const parsed = parseWorkflowMetadata(
        params,
        IPC_CHANNELS.WORKFLOW_UPDATE,
      ) as UpdateWorkflowParams;
      const updated = workflowDb.updateWorkflow(workflowId, parsed);
      if (!updated) {
        throw new Error(`Workflow not found: ${workflowId}`);
      }
      return updated;
    },
  );

  ipcMain.handle(IPC_CHANNELS.WORKFLOW_DELETE, async (_, id: unknown) => {
    const workflowId = assertWorkflowId(id, IPC_CHANNELS.WORKFLOW_DELETE);
    return workflowDb.deleteWorkflow(workflowId);
  });

  ipcMain.handle(IPC_CHANNELS.WORKFLOW_GET_ALL, async () => {
    return workflowDb.getAll();
  });

  ipcMain.handle(
    IPC_CHANNELS.WORKFLOW_SAVE_STEPS,
    async (_, id: unknown, params: unknown) => {
      const workflowId = assertWorkflowId(id, IPC_CHANNELS.WORKFLOW_SAVE_STEPS);
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        throw new Error(
          `${IPC_CHANNELS.WORKFLOW_SAVE_STEPS} requires a params object`,
        );
      }
      const steps = resolveStepInputs(
        skillDb,
        (params as Partial<SaveWorkflowStepsParams>).steps,
        IPC_CHANNELS.WORKFLOW_SAVE_STEPS,
      );
      const updated = workflowDb.saveSteps(workflowId, steps);
      if (!updated) {
        throw new Error(`Workflow not found: ${workflowId}`);
      }
      return updated;
    },
  );
}
