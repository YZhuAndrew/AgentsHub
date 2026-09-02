/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  SkillDB,
  SkillWorkflowDB,
  MAX_WORKFLOW_STEPS,
} from "@agentshub/db";
import { SkillDB as DesktopSkillDB } from "../../../src/main/database/skill";
import { SkillWorkflowDB as DesktopSkillWorkflowDB } from "../../../src/main/database/skill-workflow";
import {
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
} from "../../../src/main/database/schema";
import DatabaseAdapter from "../../../src/main/database/sqlite";

/**
 * Integration tests for SkillWorkflowDB using real in-memory SQLite:
 * CRUD, ordered step replacement, FK cascade/SET NULL behavior, snapshot
 * retention, transaction rollback, and a bulk-save performance bound.
 */
describe("SkillWorkflowDB (in-memory SQLite)", () => {
  let rawDb: DatabaseAdapter.Database;
  let db: SkillWorkflowDB;
  let skillDb: SkillDB;

  beforeEach(() => {
    rawDb = new DatabaseAdapter(":memory:");
    rawDb.pragma("journal_mode = WAL");
    rawDb.pragma("foreign_keys = ON");
    rawDb.exec(SCHEMA_TABLES);
    rawDb.exec(SCHEMA_INDEXES);
    db = new SkillWorkflowDB(rawDb);
    skillDb = new SkillDB(rawDb);
  });

  const createSkill = (name: string) =>
    skillDb.create({
      name,
      description: `${name} description`,
      content: `# ${name}`,
      protocol_type: "skill",
      is_favorite: false,
    } as Parameters<SkillDB["create"]>[0]);

  const createWorkflow = (name = "写作流水线") =>
    db.createWorkflow({ name, description: "描述", iconEmoji: "✍️" });

  describe("createWorkflow / getById", () => {
    it("creates a workflow and reads it back", () => {
      const workflow = createWorkflow();
      expect(workflow.id).toBeTruthy();
      expect(workflow.name).toBe("写作流水线");
      expect(workflow.description).toBe("描述");
      expect(workflow.iconEmoji).toBe("✍️");
      expect(workflow.sortOrder).toBe(0);
      expect(workflow.steps).toEqual([]);
      expect(workflow.created_at).toBeGreaterThan(0);
    });

    it("rejects an empty name", () => {
      expect(() => db.createWorkflow({ name: "   " })).toThrow(
        "Workflow name is required",
      );
      expect(() => db.createWorkflow({ name: 42 as never })).toThrow(
        "Workflow name is required",
      );
    });

    it("returns null for a missing workflow", () => {
      expect(db.getById("missing")).toBeNull();
    });
  });

  describe("saveSteps", () => {
    it("assigns contiguous positions from array order and replaces on re-save", () => {
      const workflow = createWorkflow();
      const writer = createSkill("writer");
      const artist = createSkill("artist");

      const withSteps = db.saveSteps(workflow.id, [
        { skillId: writer.id, skillName: writer.name, note: "初稿" },
        { skillId: artist.id, skillName: artist.name },
      ]);
      expect(withSteps!.steps.map((s) => [s.position, s.skillName])).toEqual([
        [0, "writer"],
        [1, "artist"],
      ]);
      expect(withSteps!.steps[0].note).toBe("初稿");
      expect(withSteps!.steps[1].note).toBeNull();

      // Reorder via full save
      const reordered = db.saveSteps(workflow.id, [
        { skillId: artist.id, skillName: artist.name },
        { skillId: writer.id, skillName: writer.name },
      ]);
      expect(reordered!.steps.map((s) => s.skillName)).toEqual([
        "artist",
        "writer",
      ]);
      expect(reordered!.steps.map((s) => s.position)).toEqual([0, 1]);
    });

    it("returns null when the workflow does not exist", () => {
      expect(db.saveSteps("missing", [])).toBeNull();
    });

    it("rejects more than the step cap without touching existing steps", () => {
      const workflow = createWorkflow();
      db.saveSteps(workflow.id, [{ skillId: null, skillName: "a" }]);

      const tooMany = Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, i) => ({
        skillId: null,
        skillName: `s${i}`,
      }));
      expect(() => db.saveSteps(workflow.id, tooMany)).toThrow(
        `Workflow exceeds the maximum of ${MAX_WORKFLOW_STEPS} steps`,
      );
      expect(db.getById(workflow.id)!.steps).toHaveLength(1);
    });

    it("rejects steps without a skillName snapshot and rolls back atomically", () => {
      const workflow = createWorkflow();
      db.saveSteps(workflow.id, [
        { skillId: null, skillName: "keep-me" },
        { skillId: null, skillName: "keep-me-too" },
      ]);

      expect(() =>
        db.saveSteps(workflow.id, [
          { skillId: null, skillName: "ok" },
          { skillId: "some-id", skillName: "   " },
        ] as never),
      ).toThrow("requires a skillName snapshot");

      const unchanged = db.getById(workflow.id)!;
      expect(unchanged.steps.map((s) => s.skillName)).toEqual([
        "keep-me",
        "keep-me-too",
      ]);
    });

    it("rejects a non-array steps payload", async () => {
      const workflow = createWorkflow();
      expect(() =>
        db.saveSteps(workflow.id, "nope" as never),
      ).toThrow("Workflow steps must be an array");
    });
  });

  describe("foreign key behavior", () => {
    it("cascades step deletion when the workflow is deleted", () => {
      const workflow = createWorkflow();
      db.saveSteps(workflow.id, [{ skillId: null, skillName: "writer" }]);

      expect(db.deleteWorkflow(workflow.id)).toBe(true);
      const count = rawDb.get(
        "SELECT COUNT(*) AS count FROM skill_workflow_steps WHERE workflow_id = ?",
        workflow.id,
      ) as { count: number };
      expect(count.count).toBe(0);
      expect(db.getById(workflow.id)).toBeNull();
    });

    it("keeps the step with a name snapshot when the referenced skill is deleted", () => {
      const workflow = createWorkflow();
      const writer = createSkill("writer");
      db.saveSteps(workflow.id, [{ skillId: writer.id, skillName: "writer" }]);

      skillDb.delete(writer.id);

      const steps = db.getById(workflow.id)!.steps;
      expect(steps).toHaveLength(1);
      expect(steps[0].skillId).toBeNull();
      expect(steps[0].skillName).toBe("writer");
    });
  });

  describe("getAll / updateWorkflow", () => {
    it("aggregates steps per workflow and orders by sort_order then created_at", () => {
      const b = db.createWorkflow({ name: "b-workflow", sortOrder: 1 });
      const a = db.createWorkflow({ name: "a-workflow", sortOrder: 0 });
      db.saveSteps(a.id, [
        { skillId: null, skillName: "a1" },
        { skillId: null, skillName: "a2" },
      ]);
      db.saveSteps(b.id, [{ skillId: null, skillName: "b1" }]);

      const all = db.getAll();
      expect(all.map((w) => w.name)).toEqual(["a-workflow", "b-workflow"]);
      expect(all[0].steps.map((s) => s.skillName)).toEqual(["a1", "a2"]);
      expect(all[1].steps.map((s) => s.skillName)).toEqual(["b1"]);
    });

    it("updates metadata without touching steps and rejects empty names", () => {
      const workflow = createWorkflow();
      db.saveSteps(workflow.id, [{ skillId: null, skillName: "writer" }]);

      const updated = db.updateWorkflow(workflow.id, {
        name: "改名后",
        description: null,
        iconEmoji: "🎬",
      });
      expect(updated!.name).toBe("改名后");
      expect(updated!.description).toBeNull();
      expect(updated!.iconEmoji).toBe("🎬");
      expect(updated!.steps).toHaveLength(1);
      expect(updated!.updated_at).toBeGreaterThanOrEqual(workflow.created_at);

      expect(() =>
        db.updateWorkflow(workflow.id, { name: " " }),
      ).toThrow("Workflow name is required");
      expect(db.updateWorkflow("missing", { name: "x" })).toBeNull();
    });
  });

  describe("insertWorkflowDirect (backup restore)", () => {
    it("restores a workflow with explicit ids and steps", () => {
      const workflow = createWorkflow();
      db.saveSteps(workflow.id, [{ skillId: null, skillName: "writer" }]);
      const snapshot = db.getById(workflow.id)!;

      const restored = {
        ...snapshot,
        id: "restored-workflow",
        name: "restored",
        steps: snapshot.steps.map((s, i) => ({
          ...s,
          id: `restored-step-${i}`,
          workflowId: "restored-workflow",
        })),
      };
      db.insertWorkflowDirect(restored);

      const reloaded = db.getById("restored-workflow")!;
      expect(reloaded.name).toBe("restored");
      expect(reloaded.steps.map((s) => [s.id, s.skillName, s.position])).toEqual([
        ["restored-step-0", "writer", 0],
      ]);
    });
  });

  describe("performance", () => {
    it("saves and reads a 100-step workflow within an acceptable bound", () => {
      const workflow = createWorkflow("big");
      const steps = Array.from({ length: 100 }, (_, i) => ({
        skillId: null,
        skillName: `step-${i}`,
        note: `note-${i}`,
      }));

      const startSave = performance.now();
      db.saveSteps(workflow.id, steps);
      const saveMs = performance.now() - startSave;

      const startRead = performance.now();
      const reloaded = db.getById(workflow.id)!;
      const readMs = performance.now() - startRead;

      expect(reloaded.steps).toHaveLength(100);
      expect(reloaded.steps[99].position).toBe(99);
      expect(saveMs).toBeLessThan(2000);
      expect(readMs).toBeLessThan(2000);
    });
  });
});

/**
 * Desktop re-export wrappers: the workflow DB is the same class, while the
 * desktop "SkillDB" is core's CanonicalSkillDB extending the base class —
 * so updateAnalysisFields is inherited and bypasses canonical publishing.
 */
describe("desktop database wrappers", () => {
  it("re-export the workflow DB class directly", () => {
    expect(DesktopSkillWorkflowDB).toBe(SkillWorkflowDB);
  });

  it("expose a SkillDB that inherits analysis-field persistence", () => {
    expect(DesktopSkillDB).not.toBe(SkillDB);
    expect(DesktopSkillDB.prototype).toBeInstanceOf(SkillDB);
    expect(typeof DesktopSkillDB.prototype.updateAnalysisFields).toBe("function");
    expect(typeof DesktopSkillDB.prototype.renameAnalysisCategory).toBe("function");
  });
});
