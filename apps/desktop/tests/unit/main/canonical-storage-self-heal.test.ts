/**
 * @vitest-environment node
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  materializeCanonicalStorageShadow,
  readPromptCanonicalGraph,
  writeCanonicalStorageAuthority,
  writeRuntimeLayoutState,
} from "@agentshub/core";
import { acquireDatabaseClientLease, PromptDB, SkillDB } from "@agentshub/db";
import { afterEach, describe, expect, it } from "vitest";

import DatabaseAdapter from "../../../src/main/database/sqlite";
import {
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
} from "../../../src/main/database/schema";
import {
  configureRuntimePaths,
  resetRuntimePaths,
} from "../../../src/main/runtime-paths";
import {
  reconcileCanonicalStorageCatalog,
  repairCanonicalStorageFromPromptWorkspace,
} from "../../../src/main/services/canonical-storage-self-heal";

describe("canonical storage startup self-heal", () => {
  const roots: string[] = [];

  afterEach(() => {
    resetRuntimePaths();
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  function fixture() {
    const activeRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-storage-self-heal-"),
    );
    roots.push(activeRoot);
    configureRuntimePaths({ userDataPath: activeRoot });
    writeRuntimeLayoutState(activeRoot);
    const dataPath = path.join(activeRoot, "data");
    const graphPath = path.join(activeRoot, "empty-graph");
    materializeCanonicalStorageShadow({
      targetPath: graphPath,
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
            name: "file-skill",
            content: "# File skill\n",
            instructions: "# File skill\n",
            protocol_type: "skill",
            tags: [],
            is_favorite: false,
            currentVersion: 1,
            versionTrackingEnabled: true,
            created_at: Date.parse("2026-01-01T00:00:00.000Z"),
            updated_at: Date.parse("2026-01-01T00:00:00.000Z"),
          },
          versions: [],
          packageFiles: [],
        },
      ],
    });
    fs.mkdirSync(dataPath, { recursive: true });
    for (const entry of fs.readdirSync(graphPath)) {
      fs.renameSync(path.join(graphPath, entry), path.join(dataPath, entry));
    }
    fs.rmdirSync(graphPath);
    writeCanonicalStorageAuthority(activeRoot, {
      consistencyId: "a".repeat(64),
      operationId: "broken-authority",
    });

    const promptsPath = path.join(dataPath, "prompts");
    fs.mkdirSync(promptsPath, { recursive: true });
    const markdownPath = path.join(promptsPath, "file-prompt.md");
    fs.writeFileSync(
      markdownPath,
      `---
id: "shared-prompt"
title: "File title"
currentVersion: 2
createdAt: "2026-01-01T00:00:00.000Z"
updatedAt: "2026-08-18T00:00:00.000Z"
---
File current content.
`,
      "utf8",
    );
    const appearancePath = path.join(dataPath, "agent-appearance", "theme.txt");
    fs.mkdirSync(path.dirname(appearancePath), { recursive: true });
    fs.writeFileSync(appearancePath, "keep appearance", "utf8");
    const mcpCompatibilityPath = path.join(dataPath, "mcp", "library.json");
    const pluginCachePath = path.join(dataPath, "plugins", "market-cache.json");
    fs.mkdirSync(path.dirname(mcpCompatibilityPath), { recursive: true });
    fs.mkdirSync(path.dirname(pluginCachePath), { recursive: true });
    fs.writeFileSync(mcpCompatibilityPath, "{}\n", "utf8");
    fs.writeFileSync(pluginCachePath, "{}\n", "utf8");
    const secretPath = path.join(
      activeRoot,
      "secrets",
      "mcp-resource-secrets.json",
    );
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    fs.writeFileSync(secretPath, "{invalid secret store", "utf8");

    const databasePath = path.join(dataPath, "prompthub.db");
    const database = new DatabaseAdapter(databasePath);
    database.exec(SCHEMA_TABLES);
    database.exec(SCHEMA_INDEXES);
    const promptDb = new PromptDB(database);
    promptDb.insertPromptDirect({
      id: "shared-prompt",
      title: "Database title",
      userPrompt: "Database current content.",
      variables: [],
      tags: [],
      images: [],
      videos: [],
      version: 2,
      currentVersion: 2,
      usageCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    promptDb.insertVersionDirect({
      id: "version-1",
      promptId: "shared-prompt",
      version: 1,
      userPrompt: "History one",
      variables: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    database.run(
      "INSERT INTO settings (key, value) VALUES (?, ?)",
      "theme",
      "dark",
    );
    database.close();
    const downgradeMarkerPath = path.join(
      dataPath,
      ".prompthub-0.5.3-backup-done",
    );
    const standaloneBackupPath = path.join(
      dataPath,
      "prompthub.db.backup-before-0.5.3.2026-08-14T08-34-00-283Z.db",
    );
    fs.writeFileSync(downgradeMarkerPath, "legacy marker", "utf8");
    fs.writeFileSync(standaloneBackupPath, "legacy database backup", "utf8");
    return {
      activeRoot,
      appearancePath,
      databasePath,
      downgradeMarkerPath,
      markdownPath,
      mcpCompatibilityPath,
      pluginCachePath,
      secretPath,
      standaloneBackupPath,
    };
  }

  it("repairs a deterministic Markdown workspace without reading device secrets", async () => {
    const input = fixture();
    const source = new DatabaseAdapter(input.databasePath, { readOnly: true });
    expect(
      source.get("SELECT value FROM settings WHERE key = ?", "theme"),
    ).toEqual({ value: "dark" });
    source.close();

    const repaired = await repairCanonicalStorageFromPromptWorkspace({
      activeRoot: input.activeRoot,
      sourceDatabasePath: input.databasePath,
      trustedRoots: [],
      now: new Date("2026-08-18T13:00:00.000Z"),
    });

    const graph = readPromptCanonicalGraph(path.join(input.activeRoot, "data"));
    expect(graph.snapshot.prompts).toEqual([
      expect.objectContaining({
        id: "shared-prompt",
        title: "File title",
        userPrompt: "File current content.",
      }),
    ]);
    expect(graph.snapshot.promptVersions.map((item) => item.version)).toEqual([
      1, 2,
    ]);
    expect(fs.readFileSync(input.appearancePath, "utf8")).toBe(
      "keep appearance",
    );
    expect(fs.readFileSync(input.secretPath, "utf8")).toBe(
      "{invalid secret store",
    );
    expect(fs.readFileSync(input.mcpCompatibilityPath, "utf8")).toBe("{}\n");
    expect(fs.readFileSync(input.pluginCachePath, "utf8")).toBe("{}\n");
    expect(fs.existsSync(input.markdownPath)).toBe(false);
    expect(fs.existsSync(input.downgradeMarkerPath)).toBe(false);
    expect(fs.existsSync(input.standaloneBackupPath)).toBe(false);
    expect(fs.existsSync(`${input.databasePath}.migration-intent.json`)).toBe(
      false,
    );
    expect(
      fs.existsSync(
        path.join(
          repaired.recoveryArtifactPath,
          "root",
          "data",
          "prompts",
          "file-prompt.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          repaired.recoveryArtifactPath,
          "root",
          "data",
          path.basename(input.standaloneBackupPath),
        ),
      ),
    ).toBe(true);

    const prior = new DatabaseAdapter(
      path.join(repaired.recoveryArtifactPath, "root", "data", "prompthub.db"),
      { readOnly: true },
    );
    expect(
      prior.get("SELECT value FROM settings WHERE key = ?", "theme"),
    ).toEqual({ value: "dark" });
    prior.close();

    const database = new DatabaseAdapter(input.databasePath, {
      readOnly: true,
    });
    try {
      expect(new PromptDB(database).getById("shared-prompt")?.title).toBe(
        "File title",
      );
      expect(
        database
          .prepare("SELECT value FROM settings WHERE key = ?")
          .get("theme"),
      ).toEqual({ value: "dark" });
      expect(
        database.get(
          "SELECT local_repo_path FROM skills WHERE id = ?",
          "skill-1",
        ),
      ).toEqual({
        local_repo_path: path.join(
          input.activeRoot,
          "data",
          "skills",
          "skill-1",
          "files",
        ),
      });
    } finally {
      database.close();
    }
  });

  it("atomically rebuilds stale SQLite and is idempotent on the next startup", async () => {
    const input = fixture();
    await repairCanonicalStorageFromPromptWorkspace({
      activeRoot: input.activeRoot,
      sourceDatabasePath: input.databasePath,
      trustedRoots: [],
    });
    const stale = new DatabaseAdapter(input.databasePath);
    stale.run(
      "UPDATE prompts SET title = ? WHERE id = ?",
      "Stale database title",
      "shared-prompt",
    );
    // Simulate the real sequence: analysis runs after one rebuild and writes
    // DB-only fields, then the next startup rebuilds the database again.
    stale.run(
      `UPDATE skills
       SET ai_categories = ?, ai_analysis_summary = ?, ai_analyzed_at = ?, ai_analysis_content_hash = ?
       WHERE id = ?`,
      JSON.stringify(["写作/博客"]),
      "写作技能",
      Date.parse("2026-09-03T15:44:00.000Z"),
      "hash-skill-1",
      "skill-1",
    );
    stale.close();

    expect(
      reconcileCanonicalStorageCatalog({
        activeRoot: input.activeRoot,
        databasePath: input.databasePath,
      }),
    ).toEqual({ status: "rebuilt" });
    expect(
      reconcileCanonicalStorageCatalog({
        activeRoot: input.activeRoot,
        databasePath: input.databasePath,
      }),
    ).toEqual({ status: "current" });

    const rebuilt = new DatabaseAdapter(input.databasePath, { readOnly: true });
    try {
      expect(new PromptDB(rebuilt).getById("shared-prompt")?.title).toBe(
        "File title",
      );
      expect(
        rebuilt
          .prepare("SELECT value FROM settings WHERE key = ?")
          .get("theme"),
      ).toEqual({ value: "dark" });
      expect(new SkillDB(rebuilt).getById("skill-1")).toMatchObject({
        ai_categories: ["写作/博客"],
        ai_analysis_summary: "写作技能",
        ai_analyzed_at: Date.parse("2026-09-03T15:44:00.000Z"),
        ai_analysis_content_hash: "hash-skill-1",
      });
    } finally {
      rebuilt.close();
    }
  });

  it("keeps the active tree unchanged when Markdown ids are ambiguous", async () => {
    const input = fixture();
    const duplicatePath = path.join(
      input.activeRoot,
      "data",
      "prompts",
      "duplicate.md",
    );
    fs.copyFileSync(input.markdownPath, duplicatePath);
    const catalogBefore = fs.readFileSync(
      path.join(input.activeRoot, "data", "catalog.json"),
    );

    await expect(
      repairCanonicalStorageFromPromptWorkspace({
        activeRoot: input.activeRoot,
        sourceDatabasePath: input.databasePath,
        trustedRoots: [],
      }),
    ).rejects.toThrow(/duplicate/iu);

    expect(fs.readFileSync(input.markdownPath, "utf8")).toContain("File title");
    expect(fs.existsSync(duplicatePath)).toBe(true);
    expect(
      fs.readFileSync(path.join(input.activeRoot, "data", "catalog.json")),
    ).toEqual(catalogBefore);
  });

  it("rolls back a publication failure and remains retryable", async () => {
    const input = fixture();

    await expect(
      repairCanonicalStorageFromPromptWorkspace({
        activeRoot: input.activeRoot,
        sourceDatabasePath: input.databasePath,
        trustedRoots: [],
        injectFailure(stage) {
          if (stage === "verified") throw new Error("verification interrupted");
        },
      }),
    ).rejects.toThrow("verification interrupted");

    expect(fs.existsSync(input.markdownPath)).toBe(true);
    expect(() =>
      readPromptCanonicalGraph(path.join(input.activeRoot, "data")),
    ).toThrow(/canonical graph|undeclared file/iu);

    await expect(
      repairCanonicalStorageFromPromptWorkspace({
        activeRoot: input.activeRoot,
        sourceDatabasePath: input.databasePath,
        trustedRoots: [],
      }),
    ).resolves.toMatchObject({ recoveryArtifactPath: expect.any(String) });
  });

  it("does not replace SQLite while another database client is live", async () => {
    const input = fixture();
    const lease = acquireDatabaseClientLease(input.databasePath, {
      registerExitHandler: false,
    });
    try {
      await expect(
        repairCanonicalStorageFromPromptWorkspace({
          activeRoot: input.activeRoot,
          sourceDatabasePath: input.databasePath,
          trustedRoots: [],
        }),
      ).rejects.toThrow("database clients to be closed");
      expect(fs.existsSync(input.markdownPath)).toBe(true);
    } finally {
      lease.release();
    }
  });
});
