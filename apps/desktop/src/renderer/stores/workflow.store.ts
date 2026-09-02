import { create } from "zustand";

import type {
  CreateWorkflowParams,
  SaveWorkflowStepsParams,
  SkillWorkflow,
  UpdateWorkflowParams,
} from "@agentshub/shared/types";

/**
 * Workflow state is session-only and always reloaded from the DB when the
 * workflows view opens — the database is the single source of truth, so no
 * persist middleware is used.
 */
export interface WorkflowState {
  workflows: SkillWorkflow[];
  isLoading: boolean;
  error: string | null;
  selectedWorkflowId: string | null;

  loadWorkflows: (options?: { preferCache?: boolean }) => Promise<void>;
  selectWorkflow: (id: string | null) => void;
  createWorkflow: (params: CreateWorkflowParams) => Promise<SkillWorkflow | null>;
  updateWorkflow: (
    id: string,
    params: UpdateWorkflowParams,
  ) => Promise<SkillWorkflow | null>;
  deleteWorkflow: (id: string) => Promise<boolean>;
  saveWorkflowSteps: (
    id: string,
    params: SaveWorkflowStepsParams,
  ) => Promise<SkillWorkflow | null>;
}

export const useWorkflowStore = create<WorkflowState>()((set, get) => ({
  workflows: [],
  isLoading: false,
  error: null,
  selectedWorkflowId: null,

  loadWorkflows: async (options) => {
    if (options?.preferCache && get().workflows.length > 0) return;
    set({ isLoading: true, error: null });
    try {
      const workflows = await window.api.workflow.getAll();
      set({ workflows, isLoading: false });
    } catch (error) {
      set({
        isLoading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },

  selectWorkflow: (id) => set({ selectedWorkflowId: id }),

  createWorkflow: async (params) => {
    try {
      const workflow = await window.api.workflow.create(params);
      set({ workflows: [...get().workflows, workflow] });
      return workflow;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  },

  updateWorkflow: async (id, params) => {
    try {
      const updated = await window.api.workflow.update(id, params);
      if (updated) {
        set({
          workflows: get().workflows.map((workflow) =>
            workflow.id === id ? updated : workflow,
          ),
        });
      }
      return updated;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  },

  deleteWorkflow: async (id) => {
    try {
      const deleted = await window.api.workflow.delete(id);
      if (deleted) {
        set({
          workflows: get().workflows.filter((workflow) => workflow.id !== id),
          selectedWorkflowId:
            get().selectedWorkflowId === id ? null : get().selectedWorkflowId,
        });
      }
      return deleted;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  },

  saveWorkflowSteps: async (id, params) => {
    try {
      const updated = await window.api.workflow.saveSteps(id, params);
      if (updated) {
        set({
          workflows: get().workflows.map((workflow) =>
            workflow.id === id ? updated : workflow,
          ),
        });
      }
      return updated;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  },
}));
