import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DatabaseAdapter,
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
  closeDatabase,
} from "@agentshub/db";
import { afterEach, describe, expect, it } from "vitest";

import {
  LOCAL_DATABASE_AUTHORITY_TABLES,
  materializeCanonicalStorageShadow,
  readCanonicalStorageShadow,
  stageCanonicalStorageDatabase,
} from "../src/canonical-storage-shadow";

const roots: string[] = [];

afterEach(() => {
  closeDatabase();
  for (const value of roots.splice(0)) {
    fs.rmSync(value, { recursive: true, force: true });
  }
});

function root(): string {
  const value = fs.mkdtempSync(
    path.join(os.tmpdir(), "prompthub-skill-decouple-"),
  );
  roots.push(value);
  return value;
}

/** Seed a published canonical root with exactly one skill bundle. */
function seedPublishedRoot(): string {
  const targetPath = path.join(root(), "data");
  materializeCanonicalStorageShadow({
    targetPath,
    createdAt: "2026-12-01T02:00:00.000Z",
    prompts: {
      prompts: [],
      promptVersions: [],
      folders: [],
      promptRelations: [],
      outputFormatItems: [],
    },
    skills: [
      {
        skill: {
          id: "skill-1",
          name: "writer",
          content: "# Writer\n",
          instructions: "# Writer\n",
          protocol_type: "skill",
          tags: [],
          is_favorite: false,
          currentVersion: 0,
          versionTrackingEnabled: false,
          created_at: Date.parse("2026-12-01T00:00:00.000Z"),
          updated_at: Date.parse("2026-12-01T01:00:00.000Z"),
        },
        versions: [],
        packageFiles: [
          { path: "SKILL.md", sourcePath: writeSource("SKILL.md", "# Writer\n") },
        ],
      },
    ],
    rules: [],
    mcpLibrary: {
      kind: "prompthub-mcp-library",
      version: 1,
      updatedAt: "2026-12-01T01:00:00.000Z",
      servers: [],
      bindings: [],
    },
    deviceId: "device-1",
    plugins: [],
    agentProviders: [],
    generations: [],
  });
  return targetPath;
}

let sourceCounter = 0;

function writeSource(name: string, content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prompthub-src-"));
  roots.push(dir);
  const file = path.join(dir, `${sourceCounter++}-${name}`);
  fs.writeFileSync(file, content);
  return file;
}

/** Source operational database with one skill row + AI fields + picks. */
function seedSourceDatabase(dbPath: string): void {
  const database = new DatabaseAdapter(dbPath);
  database.exec(SCHEMA_TABLES);
  database.exec(SCHEMA_INDEXES);
  database.run(
    `INSERT INTO skills (
       id, name, description, content, protocol_type, tags, is_favorite,
       created_at, updated_at, library_root_id, library_path, library_state,
       repo_kind, ai_categories, ai_analysis_summary, ai_analyzed_at
     ) VALUES (
       'skill-1', 'writer', NULL, '# Writer\n', 'skill', '[]', 0,
       1, 2, 'root-1', 'writer', 'active', 'plain',
       '["writing"]', 'Writes things', 3
     )`,
  );
  database.run(
    `INSERT INTO skill_versions (id, skill_id, version, content, created_at)
     VALUES ('v-1', 'skill-1', 1, '# Writer\n', 1)`,
  );
  database.run(
    `INSERT INTO skill_library_picks (root_id, repo_path, skill_path, created_at)
     VALUES ('root-1', '', 'writer', 1)`,
  );
  database.close();
}

describe("skill-domain decoupling (isSkillLibraryActive)", () => {
  it("reads an empty, archived, or dirty data/skills without failing when active", () => {
    const states: Array<(rootPath: string) => void> = [
      // (a) empty domain
      (rootPath) => {
        fs.rmSync(path.join(rootPath, "skills"), {
          recursive: true,
          force: true,
        });
        fs.mkdirSync(path.join(rootPath, "skills"));
      },
      // (b) only an archived bundle (non-bundle subdirectory name)
      (rootPath) => {
        const skillsDir = path.join(rootPath, "skills");
        fs.rmSync(skillsDir, { recursive: true, force: true });
        fs.mkdirSync(path.join(skillsDir, "archived-2026"), {
          recursive: true,
        });
        fs.writeFileSync(
          path.join(skillsDir, "archived-2026", "bundle.tar.gz"),
          "archive-bytes",
        );
      },
      // (c) loose files and OS metadata
      (rootPath) => {
        const skillsDir = path.join(rootPath, "skills");
        fs.rmSync(skillsDir, { recursive: true, force: true });
        fs.mkdirSync(skillsDir, { recursive: true });
        fs.writeFileSync(path.join(skillsDir, "stray.txt"), "junk");
        fs.writeFileSync(path.join(skillsDir, ".DS_Store"), "junk");
      },
    ];

    for (const [index, mutate] of states.entries()) {
      const rootPath = seedPublishedRoot();
      mutate(rootPath);
      const shadow = readCanonicalStorageShadow(rootPath, {
        skillLibraryActive: true,
      });
      expect(shadow.skills, `state ${index}`).toEqual([]);
      expect(shadow.domainCounts.skills).toBe(0);
      // Other domains keep flowing through the same read.
      expect(shadow.domainCounts.rules).toBe(0);
    }
  });

  it("keeps baseline behavior when the library is not active", () => {
    const rootPath = seedPublishedRoot();
    const baseline = readCanonicalStorageShadow(rootPath);
    expect(baseline.skills).toHaveLength(1);
    expect(baseline.skills[0]?.skill.id).toBe("skill-1");
  });

  it("rebuilds the database without touching skill rows and preserves AI fields when active", () => {
    const rootPath = seedPublishedRoot();
    // The migrated world: data/skills no longer holds valid bundles.
    fs.rmSync(path.join(rootPath, "skills"), { recursive: true, force: true });
    fs.mkdirSync(path.join(rootPath, "skills"));
    fs.writeFileSync(path.join(rootPath, "skills", "stray.txt"), "junk");

    const sourcePath = path.join(root(), "source.db");
    seedSourceDatabase(sourcePath);
    const databasePath = path.join(root(), "staged.db");

    const result = stageCanonicalStorageDatabase(rootPath, databasePath, {
      skillLibraryActive: true,
      operationalSourceDatabasePath: sourcePath,
    });
    expect(result.domainCounts.skills).toBe(0);

    const staged = new DatabaseAdapter(databasePath, { readOnly: true });
    try {
      const skillRow = staged
        .prepare(
          `SELECT id, library_root_id, library_path, library_state, repo_kind,
                  ai_categories, ai_analysis_summary, ai_analyzed_at
           FROM skills WHERE id = 'skill-1'`,
        )
        .get() as
        | {
            id: string;
            library_root_id: string;
            library_path: string;
            library_state: string;
            repo_kind: string;
            ai_categories: string;
            ai_analysis_summary: string;
            ai_analyzed_at: number;
          }
        | undefined;
      // The row survives via the skillLibrary preserved-table class, with
      // user-owned derived fields intact.
      // 该行经 skillLibrary 保留表类复制存活，用户派生字段完好。
      expect(skillRow).toMatchObject({
        id: "skill-1",
        library_root_id: "root-1",
        library_path: "writer",
        library_state: "active",
        repo_kind: "plain",
        ai_categories: '["writing"]',
        ai_analysis_summary: "Writes things",
        ai_analyzed_at: 3,
      });
      const versionCount = (
        staged.prepare("SELECT COUNT(*) AS c FROM skill_versions").get() as {
          c: number;
        }
      ).c;
      expect(versionCount).toBe(1);
      const pickRow = staged
        .prepare("SELECT COUNT(*) AS c FROM skill_library_picks")
        .get() as { c: number };
      expect(pickRow.c).toBe(1);
      // The resource catalog carries no skill records when decoupled.
      const skillRecords = staged
        .prepare(
          "SELECT COUNT(*) AS c FROM canonical_resources WHERE resource_type = 'skill'",
        )
        .get() as { c: number };
      expect(skillRecords.c).toBe(0);
    } finally {
      staged.close();
    }
  });

  it("projects skill bundles into the staged database when not active (baseline)", () => {
    const rootPath = seedPublishedRoot();
    const sourcePath = path.join(root(), "source-baseline.db");
    seedSourceDatabase(sourcePath);
    const databasePath = path.join(root(), "staged-baseline.db");
    const result = stageCanonicalStorageDatabase(rootPath, databasePath, {
      operationalSourceDatabasePath: sourcePath,
    });
    expect(result.domainCounts.skills).toBe(1);
    // Baseline keeps the established AI-field carry-forward behavior.
    // 基线保持既有的 AI 字段回填行为。
    expect(result.preservedSkillAnalysisFields).toBe(1);
    const staged = new DatabaseAdapter(databasePath, { readOnly: true });
    try {
      const row = staged
        .prepare("SELECT content FROM skills WHERE id = 'skill-1'")
        .get() as { content: string } | undefined;
      // Baseline: the row comes from the bundle projection, not preservation.
      // 基线：行来自 bundle 投影，而非保留复制。
      expect(row?.content).toBe("# Writer\n");
    } finally {
      staged.close();
    }
  });

  it("declares the skillLibrary preserved-table class", () => {
    expect(LOCAL_DATABASE_AUTHORITY_TABLES.skillLibrary).toEqual([
      "skills",
      "skill_versions",
      "skill_library_picks",
      "skill_workflows",
      "skill_workflow_steps",
    ]);
  });
});
