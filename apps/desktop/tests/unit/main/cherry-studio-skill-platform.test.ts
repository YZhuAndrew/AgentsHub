/**
 * @vitest-environment node
 */
import * as crypto from "crypto";
import { closeSync, openSync, readSync, writeSync } from "fs";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import DatabaseAdapter from "../../../src/main/database/sqlite";
import {
  getCherryStudioPlatformSkillMetadata,
  getCherryStudioSkillStatus,
  installCherryStudioSkill,
  uninstallCherryStudioPlatformSkill,
  uninstallCherryStudioSkill,
} from "../../../src/main/services/cherry-studio-skill-platform";

const CHERRY_PLATFORM: SkillPlatform = {
  id: "cherry-studio",
  name: "Cherry Studio",
  icon: "Bot",
  rootDir: {
    darwin: "/unused",
    win32: "/unused",
    linux: "/unused",
  },
  skillsRelativePath: "Data/Skills",
};

interface GlobalSkillRow {
  id: string;
  name: string;
  description: string | null;
  folder_name: string;
  tags: string;
  content_hash: string;
}

let tempRoot: string;

function createCherryStudioSchema(database: DatabaseAdapter.Database): void {
  database.exec(`
    CREATE TABLE agent_global_skill (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      description text,
      folder_name text NOT NULL,
      source text NOT NULL,
      source_url text,
      namespace text,
      author text,
      tags text DEFAULT '[]' NOT NULL,
      content_hash text NOT NULL,
      is_enabled integer DEFAULT false NOT NULL,
      created_at integer NOT NULL,
      updated_at integer NOT NULL
    );
    CREATE UNIQUE INDEX agent_global_skill_folder_name_unique
      ON agent_global_skill (folder_name);
    CREATE TABLE agent (
      id text PRIMARY KEY NOT NULL,
      type text NOT NULL,
      name text NOT NULL,
      description text DEFAULT '' NOT NULL,
      accessible_paths text DEFAULT '[]' NOT NULL,
      instructions text NOT NULL,
      model text NOT NULL,
      plan_model text,
      small_model text,
      mcps text DEFAULT '[]' NOT NULL,
      allowed_tools text DEFAULT '[]' NOT NULL,
      configuration text DEFAULT '{}' NOT NULL,
      sort_order integer DEFAULT 0 NOT NULL,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      deleted_at integer
    );
    CREATE TABLE agent_skill (
      agent_id text NOT NULL,
      skill_id text NOT NULL,
      is_enabled integer DEFAULT false NOT NULL,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      PRIMARY KEY (agent_id, skill_id)
    );
  `);
}

function createModernCherryStudioSchema(
  database: DatabaseAdapter.Database,
): void {
  database.exec(`
    CREATE TABLE skills (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      description text,
      folder_name text NOT NULL,
      source text NOT NULL,
      source_url text,
      namespace text,
      author text,
      tags text,
      content_hash text NOT NULL,
      is_enabled integer DEFAULT true NOT NULL,
      created_at integer NOT NULL,
      updated_at integer NOT NULL
    );
    CREATE UNIQUE INDEX skills_folder_name_unique ON skills (folder_name);
    CREATE TABLE agents (
      id text PRIMARY KEY NOT NULL,
      type text NOT NULL,
      name text NOT NULL,
      description text,
      accessible_paths text,
      instructions text,
      model text NOT NULL,
      plan_model text,
      small_model text,
      mcps text,
      allowed_tools text,
      configuration text,
      created_at text NOT NULL,
      updated_at text NOT NULL,
      sort_order integer DEFAULT 0 NOT NULL,
      deleted_at text
    );
    CREATE TABLE agent_skills (
      agent_id text NOT NULL,
      skill_id text NOT NULL,
      is_enabled integer DEFAULT false NOT NULL,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      PRIMARY KEY (agent_id, skill_id)
    );
  `);
}

function options() {
  return { overrides: { "cherry-studio": tempRoot } };
}

function dbPath(): string {
  return path.join(tempRoot, "cherrystudio.sqlite");
}

function currentDbPath(): string {
  return path.join(tempRoot, "Data", "cherrystudio.sqlite");
}

function modernDbPath(): string {
  return path.join(tempRoot, "Data", "agents.db");
}

function modernSingularDbPath(): string {
  return path.join(tempRoot, "Data", "agent.db");
}

/**
 * Flip the SQLite header read/write version bytes (offsets 18-19) so the
 * database reports WAL journal mode. The bundled node-sqlite3-wasm engine
 * cannot service WAL shared-memory access, mirroring real Cherry Studio
 * main databases on current releases.
 */
function setSqliteJournalVersion(databasePath: string, version: number): void {
  const fd = openSync(databasePath, "r+");
  try {
    const header = Buffer.alloc(2);
    readSync(fd, header, 0, 2, 18);
    header[0] = version;
    header[1] = version;
    writeSync(fd, header, 0, 2, 18);
  } finally {
    closeSync(fd);
  }
}

async function writeSkillPackage(
  folderName: string,
  skillMd: string,
): Promise<string> {
  const sourceDir = path.join(tempRoot, "source", folderName);
  await fs.mkdir(path.join(sourceDir, "references", "nested"), {
    recursive: true,
  });
  await fs.writeFile(path.join(sourceDir, "SKILL.md"), skillMd, "utf-8");
  await fs.writeFile(
    path.join(sourceDir, "references", "nested", "example.txt"),
    "nested asset",
    "utf-8",
  );
  return sourceDir;
}

function readGlobalSkill(folderName: string): GlobalSkillRow | undefined {
  const database = new DatabaseAdapter(dbPath());
  try {
    return database.get(
      `SELECT id, name, description, folder_name, tags, content_hash
       FROM agent_global_skill
       WHERE folder_name = ?`,
      folderName,
    ) as GlobalSkillRow | undefined;
  } finally {
    database.close();
  }
}

function getSqlRow(sql: string, ...params: unknown[]): unknown {
  const database = new DatabaseAdapter(dbPath());
  try {
    return database.get(sql, ...params);
  } finally {
    database.close();
  }
}

function getModernSqlRow(sql: string, ...params: unknown[]): unknown {
  const database = new DatabaseAdapter(modernDbPath());
  try {
    return database.get(sql, ...params);
  } finally {
    database.close();
  }
}

describe("cherry-studio-skill-platform", () => {
  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ph-cherry-skill-"));
    const database = new DatabaseAdapter(dbPath());
    createCherryStudioSchema(database);
    database.close();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("does not report installed when a skill folder exists without Cherry Studio DB registration", async () => {
    await fs.mkdir(path.join(tempRoot, "Data", "Skills", "writer"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tempRoot, "Data", "Skills", "writer", "SKILL.md"),
      "---\nname: writer\n---\ncontent",
      "utf-8",
    );

    await expect(
      getCherryStudioSkillStatus(CHERRY_PLATFORM, "writer", options()),
    ).resolves.toBe(false);
  });

  it("copies the whole skill package and registers agent_global_skill with safe SQL parameters", async () => {
    const skillMd = [
      "---",
      "name: writer",
      'description: "CJK 中文 🏳️‍🌈 \'; DROP TABLE agent_global_skill; --"',
      "author: icelemon",
      "tags: [prompt, 安全]",
      "---",
      "Use the nested reference file.",
      "",
    ].join("\n");
    const sourceDir = await writeSkillPackage("writer", skillMd);

    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "writer",
      sourceDir,
      options(),
    );

    await expect(
      fs.readFile(
        path.join(
          tempRoot,
          "Data",
          "Skills",
          "writer",
          "references",
          "nested",
          "example.txt",
        ),
        "utf-8",
      ),
    ).resolves.toBe("nested asset");

    const row = readGlobalSkill("writer");
    expect(row).toMatchObject({
      name: "writer",
      folder_name: "writer",
    });
    expect(row?.description).toContain("DROP TABLE");
    expect(JSON.parse(row?.tags ?? "[]")).toEqual(["prompt", "安全"]);
    expect(row?.content_hash).toBe(
      crypto.createHash("sha256").update(skillMd).digest("hex"),
    );
    expect(
      getSqlRow(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_global_skill'",
      ),
    ).toBeTruthy();
    await expect(
      getCherryStudioSkillStatus(CHERRY_PLATFORM, "writer", options()),
    ).resolves.toBe(true);
  });

  it("copy mode dereferences a symlinked source directory", async () => {
    const realSourceDir = await writeSkillPackage(
      "linked-copy-source",
      "---\nname: linked-copy-source\n---\ncontent",
    );
    const linkedSourceDir = path.join(tempRoot, "linked-source-root");
    await fs.symlink(realSourceDir, linkedSourceDir, "dir");

    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "linked-copy-source",
      linkedSourceDir,
      options(),
    );

    const targetDir = path.join(
      tempRoot,
      "Data",
      "Skills",
      "linked-copy-source",
    );
    expect((await fs.lstat(targetDir)).isSymbolicLink()).toBe(false);
    await expect(
      fs.readFile(
        path.join(targetDir, "references", "nested", "example.txt"),
        "utf-8",
      ),
    ).resolves.toBe("nested asset");

    await fs.writeFile(
      path.join(realSourceDir, "SKILL.md"),
      "---\nname: linked-copy-source\n---\nchanged",
      "utf-8",
    );
    await expect(
      fs.readFile(path.join(targetDir, "SKILL.md"), "utf-8"),
    ).resolves.toBe("---\nname: linked-copy-source\n---\ncontent");
  });

  it("uses the current Cherry Studio Data/agents.db schema when present", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const database = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(database);
    database.close();
    const sourceDir = await writeSkillPackage(
      "svg",
      "---\nname: svg\ndescription: SVG helper\n---\ncontent",
    );

    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "svg",
      sourceDir,
      options(),
    );

    const modernDb = new DatabaseAdapter(modernDbPath());
    try {
      expect(
        modernDb.get(
          "SELECT folder_name FROM skills WHERE folder_name = ?",
          "svg",
        ),
      ).toMatchObject({ folder_name: "svg" });
      expect(
        modernDb.get(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_global_skill'",
        ),
      ).toBeNull();
    } finally {
      modernDb.close();
    }
    await expect(
      fs.access(path.join(tempRoot, "Data", "Skills", "svg", "SKILL.md")),
    ).resolves.toBeUndefined();
    await expect(
      getCherryStudioSkillStatus(CHERRY_PLATFORM, "svg", options()),
    ).resolves.toBe(true);
  });

  it("closes the database and reports not installed when a capability probe throws", async () => {
    const sourceDir = await writeSkillPackage(
      "probe-failure",
      "---\nname: probe-failure\n---\ncontent",
    );
    await fs.mkdir(path.join(tempRoot, "Data", "Skills", "probe-failure"), {
      recursive: true,
    });
    await fs.copyFile(
      path.join(sourceDir, "SKILL.md"),
      path.join(tempRoot, "Data", "Skills", "probe-failure", "SKILL.md"),
    );
    const close = vi.spyOn(DatabaseAdapter.prototype, "close");
    vi.spyOn(DatabaseAdapter.prototype, "get").mockImplementationOnce(() => {
      throw new Error("capability probe failed");
    });

    await expect(
      getCherryStudioSkillStatus(CHERRY_PLATFORM, "probe-failure", options()),
    ).resolves.toBe(false);
    expect(close).toHaveBeenCalledOnce();
  });

  it("falls through a WAL-mode legacy main database to the modern agents.db registry", async () => {
    await fs.mkdir(path.dirname(currentDbPath()), { recursive: true });
    await fs.rename(dbPath(), currentDbPath());
    setSqliteJournalVersion(currentDbPath(), 2);
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const modernDatabase = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(modernDatabase);
    modernDatabase.close();

    const sourceDir = await writeSkillPackage(
      "huashu-excel",
      "---\nname: huashu-excel\ndescription: demo\n---\ncontent",
    );
    await installCherryStudioSkill(CHERRY_PLATFORM, "huashu-excel", sourceDir, options());

    expect(
      getModernSqlRow(
        "SELECT folder_name FROM skills WHERE folder_name = ?",
        "huashu-excel",
      ),
    ).toMatchObject({ folder_name: "huashu-excel" });
    // Cherry Studio deletes symlinks from its managed library, so installs
    // are always real copies.
    expect(
      (
        await fs.lstat(path.join(tempRoot, "Data", "Skills", "huashu-excel"))
      ).isSymbolicLink(),
    ).toBe(false);
    await expect(
      getCherryStudioSkillStatus(CHERRY_PLATFORM, "huashu-excel", options()),
    ).resolves.toBe(true);

    setSqliteJournalVersion(currentDbPath(), 1);
    const legacyDatabase = new DatabaseAdapter(currentDbPath());
    try {
      expect(
        legacyDatabase.get(
          "SELECT count(*) AS c FROM agent_global_skill WHERE folder_name = ?",
          "huashu-excel",
        ),
      ).toEqual({ c: 0 });
    } finally {
      legacyDatabase.close();
    }
  });

  it("prefers the modern skills registry over an openable legacy registry", async () => {
    await fs.mkdir(path.dirname(currentDbPath()), { recursive: true });
    const legacyInData = new DatabaseAdapter(currentDbPath());
    createCherryStudioSchema(legacyInData);
    legacyInData.close();
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const modernDatabase = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(modernDatabase);
    modernDatabase.close();

    const sourceDir = await writeSkillPackage(
      "modern-first",
      "---\nname: modern-first\n---\ncontent",
    );
    await installCherryStudioSkill(CHERRY_PLATFORM, "modern-first", sourceDir, {
      ...options(),
      mode: "symlink",
    });

    expect(
      getModernSqlRow(
        "SELECT folder_name FROM skills WHERE folder_name = ?",
        "modern-first",
      ),
    ).toMatchObject({ folder_name: "modern-first" });
    const legacyDatabase = new DatabaseAdapter(currentDbPath());
    try {
      expect(
        legacyDatabase.get(
          "SELECT count(*) AS c FROM agent_global_skill WHERE folder_name = ?",
          "modern-first",
        ),
      ).toEqual({ c: 0 });
    } finally {
      legacyDatabase.close();
    }
  });

  it("skips a candidate database without a supported skills table", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernSingularDbPath()), { recursive: true });
    const unrelatedDatabase = new DatabaseAdapter(modernSingularDbPath());
    unrelatedDatabase.exec("CREATE TABLE unrelated (x integer)");
    unrelatedDatabase.close();
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const modernDatabase = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(modernDatabase);
    modernDatabase.close();

    const sourceDir = await writeSkillPackage(
      "table-fallthrough",
      "---\nname: table-fallthrough\n---\ncontent",
    );
    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "table-fallthrough",
      sourceDir,
      options(),
    );

    expect(
      getModernSqlRow(
        "SELECT folder_name FROM skills WHERE folder_name = ?",
        "table-fallthrough",
      ),
    ).toMatchObject({ folder_name: "table-fallthrough" });
  });

  it("fails with per-candidate reasons when every candidate database is unusable", async () => {
    await fs.mkdir(path.dirname(currentDbPath()), { recursive: true });
    await fs.rename(dbPath(), currentDbPath());
    setSqliteJournalVersion(currentDbPath(), 2);

    const sourceDir = await writeSkillPackage(
      "wal-only",
      "---\nname: wal-only\n---\ncontent",
    );
    await expect(
      installCherryStudioSkill(CHERRY_PLATFORM, "wal-only", sourceDir, options()),
    ).rejects.toThrow(
      /Cherry Studio database not found[\s\S]*cherrystudio\.sqlite[\s\S]*unable to open database file/,
    );
    await expect(
      fs.access(path.join(tempRoot, "Data", "Skills", "wal-only")),
    ).rejects.toThrow();
  });

  it("prefers the current Data/cherrystudio.sqlite registry over a compatible legacy database", async () => {
    await fs.mkdir(path.dirname(currentDbPath()), { recursive: true });
    const currentDatabase = new DatabaseAdapter(currentDbPath());
    createModernCherryStudioSchema(currentDatabase);
    currentDatabase.close();
    const sourceDir = await writeSkillPackage(
      "current-v2",
      "---\nname: current-v2\n---\ncontent",
    );

    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "current-v2",
      sourceDir,
      options(),
    );

    const selectedDatabase = new DatabaseAdapter(currentDbPath());
    try {
      expect(
        selectedDatabase.get(
          "SELECT folder_name FROM skills WHERE folder_name = ?",
          "current-v2",
        ),
      ).toMatchObject({ folder_name: "current-v2" });
    } finally {
      selectedDatabase.close();
    }
    expect(readGlobalSkill("current-v2")).toBeNull();
    await expect(
      fs.access(
        path.join(tempRoot, "Data", "Skills", "current-v2", "SKILL.md"),
      ),
    ).resolves.toBeUndefined();
  });

  it("replaces a symlink install left by an older AgentsHub version with a real copy", async () => {
    const sourceDir = await writeSkillPackage(
      "linked-writer",
      "---\nname: linked-writer\n---\ncontent",
    );
    const targetDir = path.join(tempRoot, "Data", "Skills", "linked-writer");
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    await fs.symlink(sourceDir, targetDir, "dir");

    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "linked-writer",
      sourceDir,
      options(),
    );

    expect((await fs.lstat(targetDir)).isSymbolicLink()).toBe(false);
    await expect(
      fs.readFile(path.join(targetDir, "SKILL.md"), "utf-8"),
    ).resolves.toContain("linked-writer");
    await expect(
      getCherryStudioSkillStatus(CHERRY_PLATFORM, "linked-writer", options()),
    ).resolves.toBe(true);
    await expect(
      fs.readFile(path.join(sourceDir, "SKILL.md"), "utf-8"),
    ).resolves.toContain("linked-writer");
  });

  it("updates an existing Cherry Studio row in place so agent enablement keeps the same skill id", async () => {
    const initial = await writeSkillPackage(
      "writer-v1",
      "---\nname: writer\n---\nfirst",
    );
    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "writer",
      initial,
      options(),
    );
    const originalId = readGlobalSkill("writer")?.id;

    const updated = await writeSkillPackage(
      "writer-v2",
      "---\nname: writer\nversion: 2\n---\nsecond",
    );
    await fs.writeFile(
      path.join(updated, "references", "nested", "example.txt"),
      "updated asset",
      "utf-8",
    );

    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "writer",
      updated,
      options(),
    );

    expect(readGlobalSkill("writer")?.id).toBe(originalId);
    await expect(
      fs.readFile(
        path.join(
          tempRoot,
          "Data",
          "Skills",
          "writer",
          "references",
          "nested",
          "example.txt",
        ),
        "utf-8",
      ),
    ).resolves.toBe("updated asset");
  });

  it("uninstalls the registry row, copied folder, and enabled agent symlink", async () => {
    const sourceDir = await writeSkillPackage(
      "writer",
      "---\nname: writer\n---\ncontent",
    );
    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "writer",
      sourceDir,
      options(),
    );

    const skillId = readGlobalSkill("writer")?.id;
    const workspace = path.join(tempRoot, "workspace");
    const linkDir = path.join(workspace, ".claude", "skills");
    const linkPath = path.join(linkDir, "writer");
    await fs.mkdir(linkDir, { recursive: true });
    await fs.symlink(
      path.join(tempRoot, "Data", "Skills", "writer"),
      linkPath,
      "dir",
    );

    const now = Date.now();
    const database = new DatabaseAdapter(dbPath());
    database.run(
      `INSERT INTO agent
       (id, type, name, accessible_paths, instructions, model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      "agent-1",
      "claude-code",
      "Agent 1",
      JSON.stringify([workspace]),
      "",
      "claude",
      now,
      now,
    );
    database.run(
      `INSERT INTO agent_skill
       (agent_id, skill_id, is_enabled, created_at, updated_at)
       VALUES (?, ?, 1, ?, ?)`,
      "agent-1",
      skillId,
      now,
      now,
    );
    database.close();

    await uninstallCherryStudioSkill(CHERRY_PLATFORM, "writer", options());

    expect(readGlobalSkill("writer")).toBeFalsy();
    expect(
      getSqlRow("SELECT skill_id FROM agent_skill WHERE skill_id = ?", skillId),
    ).toBeFalsy();
    await expect(
      fs.access(path.join(tempRoot, "Data", "Skills", "writer")),
    ).rejects.toThrow();
    await expect(fs.lstat(linkPath)).rejects.toThrow();
  });

  it("uninstalls current Cherry Studio skills from agents.db and agent_skills", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const database = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(database);
    database.close();
    const sourceDir = await writeSkillPackage(
      "modern-writer",
      "---\nname: modern-writer\n---\ncontent",
    );
    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "modern-writer",
      sourceDir,
      options(),
    );

    const row = getModernSqlRow(
      "SELECT id FROM skills WHERE folder_name = ?",
      "modern-writer",
    ) as { id: string };
    const now = Date.now();
    const modernDb = new DatabaseAdapter(modernDbPath());
    modernDb.run(
      `INSERT INTO agents (id, type, name, accessible_paths, model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      "agent-1",
      "claude-code",
      "Agent 1",
      JSON.stringify([]),
      "claude",
      String(now),
      String(now),
    );
    modernDb.run(
      `INSERT INTO agent_skills (agent_id, skill_id, is_enabled, created_at, updated_at)
       VALUES (?, ?, 0, ?, ?)`,
      "agent-1",
      row.id,
      now,
      now,
    );
    modernDb.close();

    await uninstallCherryStudioPlatformSkill(
      CHERRY_PLATFORM,
      path.join(tempRoot, "Data", "Skills", "modern-writer"),
      options(),
    );

    expect(
      getModernSqlRow("SELECT id FROM skills WHERE id = ?", row.id),
    ).toBeFalsy();
    expect(
      getModernSqlRow(
        "SELECT skill_id FROM agent_skills WHERE skill_id = ?",
        row.id,
      ),
    ).toBeFalsy();
    await expect(
      fs.access(path.join(tempRoot, "Data", "Skills", "modern-writer")),
    ).rejects.toThrow();
  });

  it("rejects uninstalling Cherry Studio built-in skills and leaves data intact", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const database = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(database);
    database.exec(
      "ALTER TABLE skills ADD COLUMN builtin integer DEFAULT 0 NOT NULL",
    );
    database.close();
    const sourceDir = await writeSkillPackage(
      "builtin-writer",
      "---\nname: builtin-writer\n---\ncontent",
    );
    await installCherryStudioSkill(
      CHERRY_PLATFORM,
      "builtin-writer",
      sourceDir,
      options(),
    );
    const modernDb = new DatabaseAdapter(modernDbPath());
    modernDb.run(
      "UPDATE skills SET builtin = 1 WHERE folder_name = ?",
      "builtin-writer",
    );
    modernDb.close();

    await expect(
      uninstallCherryStudioPlatformSkill(
        CHERRY_PLATFORM,
        path.join(tempRoot, "Data", "Skills", "builtin-writer"),
        options(),
      ),
    ).rejects.toThrow(/built-in skill/);

    expect(
      getModernSqlRow(
        "SELECT id FROM skills WHERE folder_name = ? AND builtin = 1",
        "builtin-writer",
      ),
    ).toBeTruthy();
    await expect(
      fs.access(
        path.join(tempRoot, "Data", "Skills", "builtin-writer", "SKILL.md"),
      ),
    ).resolves.toBeUndefined();
  });

  it("reports current Cherry Studio source=builtin skills as platform built-ins", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const database = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(database);
    const now = Date.now();
    database.run(
      `INSERT INTO skills
       (id, name, description, folder_name, source, source_url, namespace, author, tags, content_hash, is_enabled, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, '[]', ?, 1, ?, ?)`,
      "builtin-find-skills",
      "find-skills",
      "find-skills",
      "builtin",
      "hash-find-skills",
      now,
      now,
    );
    database.close();
    const skillDir = path.join(tempRoot, "Data", "Skills", "find-skills");
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: find-skills\n---\ncontent",
      "utf-8",
    );

    await expect(
      getCherryStudioPlatformSkillMetadata(
        CHERRY_PLATFORM,
        skillDir,
        options(),
      ),
    ).resolves.toEqual({ isBuiltin: true });
  });

  it("reports current Cherry Studio Data/agent.db builtin skills as platform built-ins", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernSingularDbPath()), { recursive: true });
    const database = new DatabaseAdapter(modernSingularDbPath());
    createModernCherryStudioSchema(database);
    const now = Date.now();
    database.run(
      `INSERT INTO skills
       (id, name, description, folder_name, source, source_url, namespace, author, tags, content_hash, is_enabled, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, '[]', ?, 1, ?, ?)`,
      "builtin-dev",
      "dev",
      "dev",
      "builtin",
      "hash-dev",
      now,
      now,
    );
    database.close();
    const skillDir = path.join(tempRoot, "Data", "Skills", "dev");
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: dev\n---\ncontent",
      "utf-8",
    );

    await expect(
      getCherryStudioPlatformSkillMetadata(
        CHERRY_PLATFORM,
        skillDir,
        options(),
      ),
    ).resolves.toEqual({ isBuiltin: true });
    await expect(
      uninstallCherryStudioPlatformSkill(CHERRY_PLATFORM, skillDir, options()),
    ).rejects.toThrow(/built-in skill/);
  });

  it("rejects uninstalling current Cherry Studio source=builtin skills and leaves data intact", async () => {
    await fs.rm(dbPath(), { force: true });
    await fs.mkdir(path.dirname(modernDbPath()), { recursive: true });
    const database = new DatabaseAdapter(modernDbPath());
    createModernCherryStudioSchema(database);
    const now = Date.now();
    database.run(
      `INSERT INTO skills
       (id, name, description, folder_name, source, source_url, namespace, author, tags, content_hash, is_enabled, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, '[]', ?, 1, ?, ?)`,
      "builtin-find-skills",
      "find-skills",
      "find-skills",
      "builtin",
      "hash-find-skills",
      now,
      now,
    );
    database.close();
    const skillDir = path.join(tempRoot, "Data", "Skills", "find-skills");
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: find-skills\n---\ncontent",
      "utf-8",
    );

    await expect(
      uninstallCherryStudioPlatformSkill(CHERRY_PLATFORM, skillDir, options()),
    ).rejects.toThrow(/built-in skill/);

    expect(
      getModernSqlRow(
        "SELECT id FROM skills WHERE folder_name = ? AND source = ?",
        "find-skills",
        "builtin",
      ),
    ).toBeTruthy();
    await expect(
      fs.access(path.join(skillDir, "SKILL.md")),
    ).resolves.toBeUndefined();
  });

  it("rejects platform-skill uninstall paths outside Cherry Studio skills dir", async () => {
    await expect(
      uninstallCherryStudioPlatformSkill(
        CHERRY_PLATFORM,
        path.join(tempRoot, "outside", "writer"),
        options(),
      ),
    ).rejects.toThrow(/outside platform/);
  });
});
