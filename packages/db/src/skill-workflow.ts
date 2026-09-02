import Database from "./adapter";
import { v4 as uuidv4 } from "uuid";
import type {
  CreateWorkflowParams,
  SkillWorkflow,
  SkillWorkflowStep,
  UpdateWorkflowParams,
  WorkflowStepInput,
} from "@agentshub/shared/types";

/** Hard cap on steps per workflow, mirrored by IPC validation. */
export const MAX_WORKFLOW_STEPS = 200;

interface WorkflowRow {
  id: string;
  name: string;
  description: string | null;
  icon_emoji: string | null;
  sort_order: number | null;
  created_at: number;
  updated_at: number | null;
}

interface WorkflowStepRow {
  id: string;
  workflow_id: string;
  skill_id: string | null;
  skill_name: string;
  position: number;
  note: string | null;
  created_at: number;
}

function rowToStep(row: WorkflowStepRow): SkillWorkflowStep {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    skillId: row.skill_id,
    skillName: row.skill_name,
    position: row.position,
    note: row.note,
    createdAt: row.created_at,
  };
}

function rowToWorkflow(row: WorkflowRow, steps: SkillWorkflowStep[]): SkillWorkflow {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    iconEmoji: row.icon_emoji,
    sortOrder: row.sort_order ?? 0,
    steps,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Storage for user-authored skill workflows: an ordered chain of skill
 * references plus per-step notes. Steps are always written as a full
 * replacement inside one transaction, which keeps reordering atomic and the
 * UNIQUE(workflow_id, position) invariant unbreakable.
 */
export class SkillWorkflowDB {
  constructor(protected db: Database.Database) {}

  private assertValidName(name: unknown): string {
    if (typeof name !== "string" || name.trim().length === 0) {
      throw new Error("Workflow name is required");
    }
    return name.trim();
  }

  createWorkflow(params: CreateWorkflowParams): SkillWorkflow {
    const name = this.assertValidName(params.name);
    const id = uuidv4();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO skill_workflows (id, name, description, icon_emoji, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        name,
        params.description ?? null,
        params.iconEmoji ?? null,
        params.sortOrder ?? 0,
        now,
        now,
      );
    return this.getById(id)!;
  }

  getById(id: string): SkillWorkflow | null {
    const row = this.db
      .prepare("SELECT * FROM skill_workflows WHERE id = ?")
      .get(id) as WorkflowRow | undefined;
    if (!row) return null;
    const steps = this.db
      .prepare(
        "SELECT * FROM skill_workflow_steps WHERE workflow_id = ? ORDER BY position",
      )
      .all(id) as WorkflowStepRow[];
    return rowToWorkflow(row, steps.map(rowToStep));
  }

  getAll(): SkillWorkflow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM skill_workflows ORDER BY sort_order, created_at",
      )
      .all() as WorkflowRow[];
    if (rows.length === 0) return [];
    const steps = this.db
      .prepare(
        "SELECT * FROM skill_workflow_steps ORDER BY position",
      )
      .all() as WorkflowStepRow[];
    const stepsByWorkflowId = new Map<string, SkillWorkflowStep[]>();
    for (const step of steps) {
      const list = stepsByWorkflowId.get(step.workflow_id);
      if (list) {
        list.push(rowToStep(step));
      } else {
        stepsByWorkflowId.set(step.workflow_id, [rowToStep(step)]);
      }
    }
    return rows.map((row) =>
      rowToWorkflow(row, stepsByWorkflowId.get(row.id) ?? []),
    );
  }

  updateWorkflow(
    id: string,
    params: UpdateWorkflowParams,
  ): SkillWorkflow | null {
    const existing = this.getById(id);
    if (!existing) return null;
    if (params.name !== undefined) {
      this.assertValidName(params.name);
    }

    const updates: string[] = ["updated_at = ?"];
    const values: Array<string | number | null> = [Date.now()];
    if (params.name !== undefined) {
      updates.push("name = ?");
      values.push(params.name.trim());
    }
    if (params.description !== undefined) {
      updates.push("description = ?");
      values.push(params.description);
    }
    if (params.iconEmoji !== undefined) {
      updates.push("icon_emoji = ?");
      values.push(params.iconEmoji);
    }
    if (params.sortOrder !== undefined) {
      updates.push("sort_order = ?");
      values.push(params.sortOrder);
    }
    this.db
      .prepare(
        `UPDATE skill_workflows SET ${updates.join(", ")} WHERE id = ?`,
      )
      .run(...values, id);
    return this.getById(id);
  }

  deleteWorkflow(id: string): boolean {
    const result = this.db
      .prepare("DELETE FROM skill_workflows WHERE id = ?")
      .run(id);
    return result.changes > 0;
  }

  /**
   * Replace all steps of a workflow in one transaction. Positions are
   * assigned from the array order, so contiguity is guaranteed by
   * construction; reordering is just another full save.
   */
  saveSteps(
    workflowId: string,
    steps: WorkflowStepInput[],
  ): SkillWorkflow | null {
    if (!this.getById(workflowId)) return null;
    if (!Array.isArray(steps)) {
      throw new Error("Workflow steps must be an array");
    }
    if (steps.length > MAX_WORKFLOW_STEPS) {
      throw new Error(
        `Workflow exceeds the maximum of ${MAX_WORKFLOW_STEPS} steps`,
      );
    }
    for (const [index, step] of steps.entries()) {
      if (!step || typeof step !== "object") {
        throw new Error(`Workflow step at index ${index} is missing`);
      }
      if (
        (step.skillId !== null && typeof step.skillId !== "string") ||
        typeof step.skillName !== "string" ||
        step.skillName.trim().length === 0
      ) {
        throw new Error(
          `Workflow step at index ${index} requires a skillName snapshot`,
        );
      }
      if (step.note !== undefined && step.note !== null && typeof step.note !== "string") {
        throw new Error(`Workflow step at index ${index} note must be a string`);
      }
    }

    const now = Date.now();
    const transaction = this.db.transaction(() => {
      this.db
        .prepare("DELETE FROM skill_workflow_steps WHERE workflow_id = ?")
        .run(workflowId);
      const insert = this.db.prepare(
        `INSERT INTO skill_workflow_steps (
           id, workflow_id, skill_id, skill_name, position, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      steps.forEach((step, position) => {
        insert.run(
          uuidv4(),
          workflowId,
          step.skillId,
          step.skillName.trim(),
          position,
          step.note ?? null,
          now,
        );
      });
      this.db
        .prepare(
          "UPDATE skill_workflows SET updated_at = ? WHERE id = ?",
        )
        .run(now, workflowId);
    });
    transaction();
    return this.getById(workflowId);
  }

  /**
   * Insert a workflow with explicit id and steps (for backup restore).
   * 直接插入工作流及其步骤（用于备份恢复）。
   */
  insertWorkflowDirect(workflow: SkillWorkflow): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO skill_workflows (
           id, name, description, icon_emoji, sort_order, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        workflow.id,
        workflow.name,
        workflow.description ?? null,
        workflow.iconEmoji ?? null,
        workflow.sortOrder ?? 0,
        workflow.created_at || Date.now(),
        workflow.updated_at ?? null,
      );
    const insertStep = this.db.prepare(
      `INSERT OR REPLACE INTO skill_workflow_steps (
         id, workflow_id, skill_id, skill_name, position, note, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const step of workflow.steps ?? []) {
      insertStep.run(
        step.id || uuidv4(),
        workflow.id,
        step.skillId,
        step.skillName,
        step.position,
        step.note ?? null,
        step.createdAt || Date.now(),
      );
    }
  }
}
