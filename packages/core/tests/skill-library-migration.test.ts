import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DatabaseAdapter,
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
  closeDatabase,
} from "@agentshub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  isSkillLibraryActive,
} from "../src/skill-library/skill-library-root";
import {
  readSkillLibraryMigrationJournal,
  runSkillLibraryMigration,
  SKILL_LIBRARY_MIGRATION_STATE_KEY,
} from "../src/skill-library/skill-library-migration";

let database: DatabaseAdapter;
let dataRoot: string;
let targetRoot: string;

beforeEach(() => {
  closeDatabase();
  database = new DatabaseAdapter(":memory:");
  database.exec(SCHEMA_TABLES);
  database.exec(SCHEMA_INDEXES);
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-migration-data-"));
  targetRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-migration-lib-"));
  // The activation flag needs a configured root plus the completed state.
  // 启用标志需要已配置的目录加完成状态。
  database.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryRoots', ?)",
    JSON.stringify([
      { id: "root-1", name: "lib", path: targetRoot, isDefault: true },
    ]),
  );
});

afterEach(() => {
  closeDatabase();
  fs.rmSync(dataRoot, { recursive: true, force: true });
  fs.rmSync(targetRoot, { recursive: true, force: true });
});

interface SeedOptions {
  id: string;
  name: string;
  content?: string;
  sourceUrl?: string;
  sourceDirectory?: string;
  ownerUserId?: string;
}

function seedSkill(options: SeedOptions): void {
  const id = options.id;
  const content = options.content ?? `# ${options.name}\n`;
  database.run(
    `INSERT INTO skills (
       id, name, description, content, protocol_type, tags, is_favorite,
       created_at, updated_at, owner_user_id, source_url, source_directory
     ) VALUES (?, ?, NULL, ?, 'skill', '[]', 0, 1, 2, ?, ?, ?)`,
    id,
    options.name,
    content,
    options.ownerUserId ?? null,
    options.sourceUrl ?? null,
    options.sourceDirectory ?? null,
  );
  // Canonical bundle on disk: data/skills/<id>/files/SKILL.md
  const filesDir = path.join(dataRoot, "skills", id, "files");
  fs.mkdirSync(filesDir, { recursive: true });
  fs.writeFileSync(path.join(filesDir, "SKILL.md"), content);
  fs.writeFileSync(
    path.join(dataRoot, "skills", id, "manifest.json"),
    JSON.stringify({
      resourceType: "skill",
      resourceId: id,
      schemaVersion: 1,
      revision: 1,
      contentHash: "seed",
      updatedAt: "2026-12-01T00:00:00.000Z",
    }),
  );
}

function bundleBytes(id: string): Record<string, string> {
  const filesDir = path.join(dataRoot, "skills", id, "files");
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else
        out[path.relative(filesDir, full).split(path.sep).join("/")] =
          fs.readFileSync(full, "utf8");
    }
  };
  walk(filesDir);
  return out;
}

function migrate(options: { faultAt?: string; targetRootId?: string } = {}) {
  return runSkillLibraryMigration({
    dataRoot,
    targetRoot,
    targetRootId: options.targetRootId ?? "root-1",
    db: database as unknown as import("@agentshub/db").Database,
    ...(options.faultAt ? { faultAt: options.faultAt } : {}),
  });
}

describe("runSkillLibraryMigration", () => {
  it("migrates a managed bundle into repo-name layout and rebinds the row", async () => {
    seedSkill({
      id: "skill-1",
      name: "writer",
      content: "# Writer v1\n",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/writer",
      sourceDirectory: "skills/writer",
    });
    const before = bundleBytes("skill-1");

    const result = await migrate();

    expect(result.status).toBe("completed");
    expect(result.migrated).toBe(1);
    // Target: <repo>/sourceDirectory
    const targetDir = path.join(targetRoot, "Skills", "skills", "writer");
    expect(fs.readFileSync(path.join(targetDir, "SKILL.md"), "utf8")).toBe(
      "# Writer v1\n",
    );
    const row = database
      .prepare(
        `SELECT library_root_id, library_path, repo_path, repo_kind, local_repo_path
         FROM skills WHERE id = 'skill-1'`,
      )
      .get() as {
      library_root_id: string;
      library_path: string;
      repo_path: string;
      repo_kind: string;
      local_repo_path: string;
    };
    expect(row).toMatchObject({
      library_root_id: "root-1",
      library_path: "Skills/skills/writer",
      repo_path: "Skills",
      repo_kind: "plain",
    });
    expect(row.local_repo_path).toBe(targetDir);
    // The old bundle is untouched byte for byte.
    expect(bundleBytes("skill-1")).toEqual(before);
    // Migration state flips the library on.
    const state = database
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(SKILL_LIBRARY_MIGRATION_STATE_KEY) as { value: string };
    expect(JSON.parse(state.value)).toBe("completed");
    expect(
      isSkillLibraryActive(database as unknown as import("@agentshub/db").Database),
    ).toBe(true);
  });

  it("falls back to the skill name when no source url exists", async () => {
    seedSkill({ id: "skill-2", name: "local-only" });
    await migrate();
    expect(
      fs.existsSync(path.join(targetRoot, "local-only", "SKILL.md")),
    ).toBe(true);
    const row = database
      .prepare("SELECT library_path, repo_path FROM skills WHERE id = 'skill-2'")
      .get() as { library_path: string; repo_path: string };
    expect(row).toMatchObject({ library_path: "local-only", repo_path: "local-only" });
  });

  it("binds an existing directory when the content fingerprint matches", async () => {
    fs.mkdirSync(path.join(targetRoot, "Skills", "skills", "writer"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(targetRoot, "Skills", "skills", "writer", "SKILL.md"),
      "# Writer v1\n",
    );
    seedSkill({
      id: "skill-3",
      name: "writer",
      content: "# Writer v1\n",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/writer",
      sourceDirectory: "skills/writer",
    });
    const result = await migrate();
    expect(result.bound).toBe(1);
    // No copy happened: the directory keeps its own bytes (mtime preserved
    // is not asserted, only identity of content and absence of temp dirs).
    // 未发生复制：目录保持原内容。
    expect(
      fs.readFileSync(
        path.join(targetRoot, "Skills", "skills", "writer", "SKILL.md"),
        "utf8",
      ),
    ).toBe("# Writer v1\n");
  });

  it("routes fingerprint conflicts into .prompthub-migration", async () => {
    fs.mkdirSync(path.join(targetRoot, "Skills", "skills", "writer"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(targetRoot, "Skills", "skills", "writer", "SKILL.md"),
      "# A different writer\n",
    );
    seedSkill({
      id: "skill-4",
      name: "writer",
      content: "# Writer v1\n",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/writer",
      sourceDirectory: "skills/writer",
    });
    const result = await migrate();
    expect(result.conflicted).toBe(1);
    expect(result.conflicts[0]?.skillId).toBe("skill-4");
    const row = database
      .prepare("SELECT library_path, library_state FROM skills WHERE id = 'skill-4'")
      .get() as { library_path: string; library_state: string };
    expect(row.library_state).toBe("migration-conflict");
    expect(row.library_path).toContain(".prompthub-migration");
    expect(row.library_path).toContain("writer");
    expect(
      fs.readFileSync(
        path.join(targetRoot, row.library_path, "SKILL.md"),
        "utf8",
      ),
    ).toBe("# Writer v1\n");
  });

  it("separates collection-repo skills into their source directories", async () => {
    seedSkill({
      id: "skill-5",
      name: "alpha",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/alpha",
      sourceDirectory: "skills/alpha",
    });
    seedSkill({
      id: "skill-6",
      name: "beta",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/beta",
      sourceDirectory: "skills/beta",
    });
    await migrate();
    expect(
      fs.existsSync(path.join(targetRoot, "Skills", "skills", "alpha", "SKILL.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(targetRoot, "Skills", "skills", "beta", "SKILL.md")),
    ).toBe(true);
    const row = database
      .prepare("SELECT repo_path, library_path FROM skills WHERE id = 'skill-5'")
      .get() as { repo_path: string; library_path: string };
    expect(row.repo_path).toBe("Skills");
    expect(row.library_path).toBe("Skills/skills/alpha");
  });

  it("uses owner--repo when different owners share a repo name", async () => {
    seedSkill({
      id: "skill-7",
      name: "tool",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/tool",
      sourceDirectory: "skills/tool",
    });
    seedSkill({
      id: "skill-8",
      name: "other-tool",
      sourceUrl: "https://github.com/Mallory/Skills/tree/main/skills/tool",
      sourceDirectory: "skills/tool",
    });
    await migrate();
    const row7 = database
      .prepare("SELECT library_path FROM skills WHERE id = 'skill-7'")
      .get() as { library_path: string };
    const row8 = database
      .prepare("SELECT library_path FROM skills WHERE id = 'skill-8'")
      .get() as { library_path: string };
    expect(row7.library_path.startsWith("Skills/")).toBe(true);
    expect(row8.library_path.startsWith("Mallory--Skills/")).toBe(true);
  });

  it("keeps duplicate unnamed skills from colliding via the conflict lane", async () => {
    seedSkill({ id: "skill-9", name: "twin" });
    seedSkill({ id: "skill-10", name: "twin" });
    const result = await migrate();
    // Both land somewhere; the second cannot bind the first's directory.
    const paths = (
      database
        .prepare(
          "SELECT id, library_path FROM skills WHERE id IN ('skill-9','skill-10') ORDER BY id",
        )
        .all() as Array<{ id: string; library_path: string }>
    ).map((row) => row.library_path);
    expect(new Set(paths).size).toBe(2);
    expect(result.conflicted).toBe(1);
  });

  it("routes a same-name real folder without SKILL.md into the conflict lane", async () => {
    // Real-world case (user report): the library root already holds a
    // collection repo directory whose root has no SKILL.md.
    // 真实案例：库根已有同名集合仓库目录，根上没有 SKILL.md。
    const dir = path.join(targetRoot, "ljg-skills");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), "# real repo\n");
    fs.mkdirSync(path.join(dir, "skills"), { recursive: true });
    fs.writeFileSync(path.join(dir, "skills", "inner.md"), "inner\n");

    seedSkill({ id: "skill-14", name: "ljg-skills", content: "# local copy\n" });

    const result = await migrate();
    // The real folder is untouched byte for byte.
    expect(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).toBe(
      "# real repo\n",
    );
    expect(fs.existsSync(path.join(dir, "SKILL.md"))).toBe(false);
    // The bundle landed in the conflict lane instead.
    expect(result.conflicted).toBe(1);
    const row = database
      .prepare(
        "SELECT library_path, library_state FROM skills WHERE id='skill-14'",
      )
      .get() as { library_path: string; library_state: string };
    expect(row.library_state).toBe("migration-conflict");
    expect(row.library_path.startsWith(".prompthub-migration")).toBe(true);
    expect(
      fs.readFileSync(
        path.join(targetRoot, row.library_path, "SKILL.md"),
        "utf8",
      ),
    ).toBe("# local copy\n");
  });

  it("rejects a corrupted journal instead of migrating blind", async () => {
    seedSkill({ id: "skill-11", name: "writer" });
    const journalDir = path.join(
      dataRoot,
      "operations",
      "skill-library-migration",
    );
    fs.mkdirSync(journalDir, { recursive: true });
    fs.writeFileSync(
      path.join(journalDir, "journal.json"),
      "{ not json at all",
    );
    await expect(migrate()).rejects.toThrowError(/journal/i);
  });

  it("resumes after an injected fault and produces the same end state", async () => {
    seedSkill({
      id: "skill-12",
      name: "writer",
      content: "# Writer v1\n",
      sourceUrl: "https://github.com/YZhu/Skills/tree/main/skills/writer",
      sourceDirectory: "skills/writer",
    });
    seedSkill({
      id: "skill-13",
      name: "second",
      content: "# Second\n",
    });

    await expect(
      migrate({ faultAt: "skill:skill-12:row-update" }),
    ).rejects.toThrowError(/fault/);

    // The interrupted run left a resumable journal.
    const journal = readSkillLibraryMigrationJournal(dataRoot);
    expect(journal?.status).toBe("in-progress");

    // The old bundle survived the fault byte for byte.
    const beforeResume = bundleBytes("skill-12");

    const result = await migrate();
    expect(result.status).toBe("completed");
    expect(result.migrated + result.bound).toBe(2);
    expect(bundleBytes("skill-12")).toEqual(beforeResume);
    expect(
      fs.readFileSync(
        path.join(targetRoot, "Skills", "skills", "writer", "SKILL.md"),
        "utf8",
      ),
    ).toBe("# Writer v1\n");
    expect(
      fs.readFileSync(path.join(targetRoot, "second", "SKILL.md"), "utf8"),
    ).toBe("# Second\n");
  });
});
