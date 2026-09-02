/**
 * @vitest-environment node
 */
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { closeDatabase, initDatabase } from "@agentshub/db";
import { SkillDB } from "../../../src/main/database/skill";
import {
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
} from "../../../src/main/database/schema";
import DatabaseAdapter from "../../../src/main/database/sqlite";

/**
 * Integration tests for the AI category-analysis data layer using real
 * in-memory SQLite: migration compatibility, analysis field round-trip,
 * and cross-skill category rename/merge semantics.
 */
describe("SkillDB AI analysis fields (in-memory SQLite)", () => {
  let rawDb: DatabaseAdapter.Database;
  let db: SkillDB;

  beforeEach(() => {
    rawDb = new DatabaseAdapter(":memory:");
    rawDb.pragma("journal_mode = WAL");
    rawDb.pragma("foreign_keys = ON");
    rawDb.exec(SCHEMA_TABLES);
    rawDb.exec(SCHEMA_INDEXES);
    db = new SkillDB(rawDb);
  });

  afterEach(() => {
    rawDb.close();
  });

  const createSkill = (name: string, content?: string) =>
    db.create({
      name,
      description: `${name} description`,
      content: content ?? `# ${name}\n\nInstructions for ${name}.`,
      protocol_type: "skill",
      is_favorite: false,
    } as Parameters<SkillDB["create"]>[0]);

  describe("updateAnalysisFields", () => {
    it("persists categories, summary, timestamp, and content hash", () => {
      const skill = createSkill("writer");
      const before = db.getById(skill.id)!;
      const analyzedAt = before.updated_at + 1000;

      const updated = db.updateAnalysisFields(skill.id, {
        aiCategories: ["写作", "排版"],
        aiSummary: "用于中文写作与排版的技能。",
        analyzedAt,
        contentHash: "abc123",
      });

      expect(updated).not.toBeNull();
      expect(updated!.ai_categories).toEqual(["写作", "排版"]);
      expect(updated!.ai_analysis_summary).toBe(
        "用于中文写作与排版的技能。",
      );
      expect(updated!.ai_analyzed_at).toBe(analyzedAt);
      expect(updated!.ai_analysis_content_hash).toBe("abc123");

      const reloaded = db.getById(skill.id)!;
      expect(reloaded.ai_categories).toEqual(["写作", "排版"]);
      expect(reloaded.ai_analyzed_at).toBe(analyzedAt);
    });

    it("does not bump updated_at (analysis is derived metadata)", () => {
      const skill = createSkill("writer");
      const before = db.getById(skill.id)!;

      db.updateAnalysisFields(skill.id, {
        aiCategories: ["写作"],
        aiSummary: null,
        analyzedAt: Date.now(),
        contentHash: "hash",
      });

      const after = db.getById(skill.id)!;
      expect(after.updated_at).toBe(before.updated_at);
    });

    it("overwrites a previous analysis run", () => {
      const skill = createSkill("writer");
      db.updateAnalysisFields(skill.id, {
        aiCategories: ["写作"],
        aiSummary: "old",
        analyzedAt: 1,
        contentHash: "old-hash",
      });

      db.updateAnalysisFields(skill.id, {
        aiCategories: ["生图配图"],
        aiSummary: "new",
        analyzedAt: 2,
        contentHash: "new-hash",
      });

      const after = db.getById(skill.id)!;
      expect(after.ai_categories).toEqual(["生图配图"]);
      expect(after.ai_analysis_summary).toBe("new");
      expect(after.ai_analyzed_at).toBe(2);
      expect(after.ai_analysis_content_hash).toBe("new-hash");
    });

    it("returns null for a missing skill without writing", () => {
      expect(
        db.updateAnalysisFields("missing-id", {
          aiCategories: ["写作"],
          aiSummary: null,
          analyzedAt: 1,
          contentHash: null,
        }),
      ).toBeNull();
    });

    it("survives malformed persisted ai_categories JSON without throwing", () => {
      const skill = createSkill("writer");
      rawDb
        .prepare("UPDATE skills SET ai_categories = ? WHERE id = ?")
        .run("{not-json", skill.id);

      const reloaded = db.getById(skill.id)!;
      expect(reloaded.ai_categories).toBeUndefined();
    });

    it("ignores non-string entries inside persisted ai_categories", () => {
      const skill = createSkill("writer");
      rawDb
        .prepare("UPDATE skills SET ai_categories = ? WHERE id = ?")
        .run(JSON.stringify(["写作", 3, null, { x: 1 }]), skill.id);

      expect(db.getById(skill.id)!.ai_categories).toEqual(["写作"]);
    });
  });

  describe("renameAnalysisCategory", () => {
    it("renames a category across all matching skills and returns the count", () => {
      const a = createSkill("writer");
      const b = createSkill("layout");
      const c = createSkill("coder");
      const cats = {
        [a.id]: ["写作", "排版"],
        [b.id]: ["排版"],
        [c.id]: ["开发"],
      };
      for (const [id, aiCategories] of Object.entries(cats)) {
        db.updateAnalysisFields(id, {
          aiCategories,
          aiSummary: null,
          analyzedAt: 1,
          contentHash: null,
        });
      }

      const changed = db.renameAnalysisCategory("排版", "layout");

      expect(changed).toBe(2);
      expect(db.getById(a.id)!.ai_categories).toEqual(["写作", "layout"]);
      expect(db.getById(b.id)!.ai_categories).toEqual(["layout"]);
      expect(db.getById(c.id)!.ai_categories).toEqual(["开发"]);
    });

    it("merges when the target category already exists (dedupe, keep order)", () => {
      const a = createSkill("writer");
      db.updateAnalysisFields(a.id, {
        aiCategories: ["写作", "配图"],
        aiSummary: null,
        analyzedAt: 1,
        contentHash: null,
      });
      const b = createSkill("artist");
      db.updateAnalysisFields(b.id, {
        aiCategories: ["生图"],
        aiSummary: null,
        analyzedAt: 1,
        contentHash: null,
      });

      const changed = db.renameAnalysisCategory("配图", "生图");

      expect(changed).toBe(1);
      expect(db.getById(a.id)!.ai_categories).toEqual(["写作", "生图"]);
      expect(db.getById(b.id)!.ai_categories).toEqual(["生图"]);
    });

    it("returns 0 when no skill carries the source category", () => {
      const a = createSkill("writer");
      db.updateAnalysisFields(a.id, {
        aiCategories: ["写作"],
        aiSummary: null,
        analyzedAt: 1,
        contentHash: null,
      });

      expect(db.renameAnalysisCategory("不存在", "写作")).toBe(0);
      expect(db.getById(a.id)!.ai_categories).toEqual(["写作"]);
    });

    it("rejects empty from/to category names", () => {
      const a = createSkill("writer");
      db.updateAnalysisFields(a.id, {
        aiCategories: ["写作"],
        aiSummary: null,
        analyzedAt: 1,
        contentHash: null,
      });

      expect(() => db.renameAnalysisCategory("  ", "写作")).toThrow(
        "renameAnalysisCategory requires non-empty from/to category names",
      );
      expect(() => db.renameAnalysisCategory("写作", "")).toThrow(
        "renameAnalysisCategory requires non-empty from/to category names",
      );
      expect(db.getById(a.id)!.ai_categories).toEqual(["写作"]);
    });

    it("trims surrounding whitespace in from/to names", () => {
      const a = createSkill("writer");
      db.updateAnalysisFields(a.id, {
        aiCategories: ["写作"],
        aiSummary: null,
        analyzedAt: 1,
        contentHash: null,
      });

      expect(db.renameAnalysisCategory(" 写作 ", " 生图配图 ")).toBe(1);
      expect(db.getById(a.id)!.ai_categories).toEqual(["生图配图"]);
    });
  });

  describe("persistence round-trips", () => {
    it("keeps analysis fields across insertSkillDirect (backup/restore path)", () => {
      const skill = createSkill("writer");
      db.updateAnalysisFields(skill.id, {
        aiCategories: ["写作", "排版"],
        aiSummary: "摘要",
        analyzedAt: 42,
        contentHash: "hash-1",
      });
      const full = db.getById(skill.id)!;

      db.insertSkillDirect({
        ...full,
        id: "restored-id",
        name: "writer-restore",
      });

      const restored = db.getById("restored-id")!;
      expect(restored.ai_categories).toEqual(["写作", "排版"]);
      expect(restored.ai_analysis_summary).toBe("摘要");
      expect(restored.ai_analyzed_at).toBe(42);
      expect(restored.ai_analysis_content_hash).toBe("hash-1");
    });

    it("keeps analysis fields on create when provided", () => {
      const created = db.create({
        name: "pre-analyzed",
        protocol_type: "skill",
        is_favorite: false,
        ai_categories: ["写作"],
        ai_analysis_summary: "已经分析过",
        ai_analyzed_at: 7,
        ai_analysis_content_hash: "hash-7",
      } as Parameters<SkillDB["create"]>[0]);

      const reloaded = db.getById(created.id)!;
      expect(reloaded.ai_categories).toEqual(["写作"]);
      expect(reloaded.ai_analysis_summary).toBe("已经分析过");
      expect(reloaded.ai_analyzed_at).toBe(7);
      expect(reloaded.ai_analysis_content_hash).toBe("hash-7");
    });

    it("returns skills without analysis fields as absent (not null)", () => {
      const skill = createSkill("writer");
      const reloaded = db.getById(skill.id)!;
      expect(reloaded.ai_categories).toBeUndefined();
      expect(reloaded.ai_analysis_summary).toBeUndefined();
      expect(reloaded.ai_analyzed_at).toBeUndefined();
      expect(reloaded.ai_analysis_content_hash).toBeUndefined();
    });
  });
});

/**
 * Migration compatibility: a pre-analysis database (skills table without the
 * ai_* columns) must be upgraded idempotently with row data preserved.
 */
describe("skills ai_* column migration", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "prompthub-skill-ai-"));
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const createLegacyDb = (dbPath: string): void => {
    const legacy = new DatabaseAdapter(dbPath);
    legacy.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        content TEXT,
        protocol_type TEXT DEFAULT 'mcp',
        version TEXT,
        author TEXT,
        tags TEXT,
        is_favorite INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    legacy
      .prepare(
        `INSERT INTO skills (id, name, description, content, protocol_type, version, author, tags, is_favorite, created_at, updated_at)
         VALUES ('legacy-1', 'legacy-writer', 'old', 'content', 'skill', '1.0.0', 'User', '[]', 0, 1, 2)`,
      )
      .run();
    legacy.close();
  };

  it("adds ai_* columns to a legacy database and preserves rows", () => {
    const dbPath = path.join(tempDir, "prompthub.db");
    createLegacyDb(dbPath);

    const migrated = initDatabase(dbPath);
    const columns = (
      migrated.pragma("table_info(skills)") as Array<{ name: string }>
    ).map((c) => c.name);
    expect(columns).toContain("ai_categories");
    expect(columns).toContain("ai_analysis_summary");
    expect(columns).toContain("ai_analyzed_at");
    expect(columns).toContain("ai_analysis_content_hash");

    const row = migrated.get("SELECT name FROM skills WHERE id = ?", "legacy-1");
    expect(row).toEqual({ name: "legacy-writer" });
    const aiCategories = migrated.get(
      "SELECT ai_categories FROM skills WHERE id = ?",
      "legacy-1",
    );
    expect(aiCategories).toEqual({ ai_categories: null });
  });

  it("is idempotent when run again on the migrated database", () => {
    const dbPath = path.join(tempDir, "prompthub.db");
    createLegacyDb(dbPath);
    initDatabase(dbPath);
    expect(() => initDatabase(dbPath)).not.toThrow();
  });
});
