import { ipcRenderer } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import type {
  CreateWorkflowParams,
  SaveWorkflowStepsParams,
  SkillWorkflow,
  UpdateWorkflowParams,
} from "@agentshub/shared/types";

export const workflowApi = {
  create: (params: CreateWorkflowParams): Promise<SkillWorkflow> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_CREATE, params),
  update: (
    id: string,
    params: UpdateWorkflowParams,
  ): Promise<SkillWorkflow | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_UPDATE, id, params),
  delete: (id: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_DELETE, id),
  getAll: (): Promise<SkillWorkflow[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_GET_ALL),
  saveSteps: (
    id: string,
    params: SaveWorkflowStepsParams,
  ): Promise<SkillWorkflow | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_SAVE_STEPS, id, params),
};
