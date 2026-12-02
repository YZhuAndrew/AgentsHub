import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  moveSkillInLibrary,
  previewSkillMove,
  resumePendingSkillMoves,
  type SkillLibraryMoveDeps,
} from "../src/skill-library/skill-library-move";
import { DatabaseAdapter, SCHEMA_INDEXES, SCHEMA_TABLES, closeDatabase } from "@agentshub/db";

let database: DatabaseAdapter;
let root: string;
let sourceRoot: string;
let targetRoot: string;
let opsRoot: string;

beforeEach(() => {
  closeDatabase();
  database = new DatabaseAdapter(":memory:");
  database.exec(SCHEMA_TABLES);
  database.exec(SCHEMA_INDEXES);
  root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-move-"));
  sourceRoot = path.join(root, "library-a");
  targetRoot = path.join(root, "library-b");
  opsRoot = path.join(root, "data", "operations", "skill-library-moves");
  fs.mkdirSync(sourceRoot, { recursive: true });
  fs.mkdirSync(targetRoot, { recursive: true });
  fs.mkdirSync(opsRoot, { recursive: true });
  for (const [id, rootId, libPath] of [
    ["skill-1", "root-a", "git-skill"],
    ["skill-2", "root-a", "Skills/skills/alpha"],
    ["skill-3", "root-a", "Skills/skills/beta"],
  ] as const) {
    database.run(
      `INSERT INTO skills (
         id, name, description, content, protocol_type, tags, is_favorite,
         created_at, updated_at, library_root_id, library_path, library_state,
         repo_kind, local_repo_path
       ) VALUES (?, ?, NULL, '# x', 'skill', '[]', 0, 1, 2, ?, ?, 'active', 'plain', ?)`,
      id,
      id,
      rootId,
      libPath,
      path.join(sourceRoot, ...libPath.split("/")),
    );
  }
});

afterEach(() => {
  closeDatabase();
  fs.rmSync(root, { recursive: true, force: true });
});

function seedDir(dir: string, files: Record<string, string>): void {
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(dir, ...relative.split("/"));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function defaultDeps(): SkillLibraryMoveDeps {
  return {};
}

describe("previewSkillMove", () => {
  it("reports the repo unit, destination and affected skills", async () => {
    const dir = path.join(sourceRoot, "Skills");
    seedDir(dir, {
      "skills/alpha/SKILL.md": "alpha\n",
      "skills/beta/SKILL.md": "beta\n",
    });
    run(dir, ["init", "-b", "main"]);
    const preview = await previewSkillMove({
      db: database as never,
      skillId: "skill-2",
      targetRootId: "root-b",
      roots: [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
    });
    expect(preview).toMatchObject({
      unitPath: dir,
      targetPath: path.join(targetRoot, "Skills"),
      affectedSkillIds: ["skill-2", "skill-3"],
    });
  });
});

describe("moveSkillInLibrary", () => {
  it("moves a plain-directory skill and updates its row", async () => {
    const dir = path.join(sourceRoot, "git-skill");
    seedDir(dir, { "SKILL.md": "# git skill\n", "docs/a.md": "a\n" });

    const result = await moveSkillInLibrary(
      database as never,
      "skill-1",
      { targetRootId: "root-b", opsRoot },
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      defaultDeps(),
    );

    expect(result.status).toBe("moved");
    expect(fs.existsSync(path.join(targetRoot, "git-skill", "SKILL.md"))).toBe(
      true,
    );
    expect(fs.existsSync(dir)).toBe(false);
    const row = database
      .prepare(
        `SELECT library_root_id, library_path, local_repo_path, library_state
         FROM skills WHERE id='skill-1'`,
      )
      .get() as {
      library_root_id: string;
      library_path: string;
      local_repo_path: string;
      library_state: string;
    };
    expect(row).toMatchObject({
      library_root_id: "root-b",
      library_path: "git-skill",
      library_state: "active",
    });
    expect(row.local_repo_path).toBe(path.join(targetRoot, "git-skill"));
  });

  it("moves a collection repo as one unit and updates every row", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(repo, {
      "skills/alpha/SKILL.md": "alpha\n",
      "skills/beta/SKILL.md": "beta\n",
      ".git/HEAD": "ref: refs/heads/main\n",
    });

    const result = await moveSkillInLibrary(
      database as never,
      "skill-2",
      { targetRootId: "root-b", opsRoot },
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      defaultDeps(),
    );

    expect(result.status).toBe("moved");
    expect(result.affectedSkillIds.sort()).toEqual(["skill-2", "skill-3"]);
    expect(fs.existsSync(path.join(targetRoot, "Skills", ".git"))).toBe(true);
    const rows = database
      .prepare(
        "SELECT id, library_root_id, library_path FROM skills WHERE id IN ('skill-2','skill-3')",
      )
      .all() as Array<{ id: string; library_root_id: string; library_path: string }>;
    for (const row of rows) {
      expect(row.library_root_id).toBe("root-b");
      expect(row.library_path.startsWith("Skills/skills/")).toBe(true);
    }
    // The source repo (including .git) is gone.
    expect(fs.existsSync(repo)).toBe(false);
  });

  it("returns TARGET_CONFLICT and leaves both directories byte-identical", async () => {
    const dir = path.join(sourceRoot, "git-skill");
    seedDir(dir, { "SKILL.md": "# source\n" });
    seedDir(path.join(targetRoot), { "git-skill/SKILL.md": "# target\n" });

    const result = await moveSkillInLibrary(
      database as never,
      "skill-1",
      { targetRootId: "root-b", opsRoot },
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      defaultDeps(),
    );
    expect(result.status).toBe("TARGET_CONFLICT");
    expect(
      fs.readFileSync(path.join(dir, "SKILL.md"), "utf8"),
    ).toBe("# source\n");
    expect(
      fs.readFileSync(
        path.join(targetRoot, "git-skill", "SKILL.md"),
        "utf8",
      ),
    ).toBe("# target\n");
  });

  it("rejects moving a directory into itself or below itself", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(path.join(repo, "skills/alpha"), { "SKILL.md": "alpha\n" });
    run(repo, ["init", "-b", "main"]);
    // root-b placed inside the repo unit is an illegal target.
    const nestedRoot = path.join(repo, "nested");
    fs.mkdirSync(nestedRoot, { recursive: true });
    await expect(
      moveSkillInLibrary(
        database as never,
        "skill-2",
        { targetRootId: "root-nested", opsRoot },
        [
          { id: "root-a", path: sourceRoot },
          { id: "root-nested", path: nestedRoot },
        ],
        defaultDeps(),
      ),
    ).rejects.toThrowError(/INVALID_TARGET/i);
    expect(fs.existsSync(path.join(repo, "skills/alpha/SKILL.md"))).toBe(true);
  });

  it("cross-volume moves copy, verify, then delete the source", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(repo, {
      "skills/alpha/SKILL.md": "alpha\n",
      ".git/HEAD": "ref: refs/heads/main\n",
    });
    const deps: SkillLibraryMoveDeps = {
      // Simulate a cross-volume rename failure.
      async rename() {
        const error = new Error("cross-device link") as NodeJS.ErrnoException;
        error.code = "EXDEV";
        throw error;
      },
      async copyDir(src, dest) {
        fs.cpSync(src, dest, { recursive: true });
      },
    };

    const result = await moveSkillInLibrary(
      database as never,
      "skill-2",
      { targetRootId: "root-b", opsRoot },
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      deps,
    );
    expect(result.status).toBe("moved");
    // Destination holds the full copy (including .git).
    expect(fs.readFileSync(path.join(targetRoot, "Skills", "skills/alpha/SKILL.md"), "utf8")).toBe("alpha\n");
    expect(fs.existsSync(path.join(targetRoot, "Skills", ".git"))).toBe(true);
    // The source is deleted after verification passed.
    expect(fs.existsSync(repo)).toBe(false);
    // No move journal remains on success (file-level check; the empty
    // operations directory may stay).
    // 成功后不残留移动日志（按文件断言；空目录允许保留）。
    expect(
      fs.existsSync(path.join(opsRoot, "skill-library-moves")),
    ).toBe(false);
  });

  it("keeps the source intact when the cross-volume copy fails", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(repo, {
      "skills/alpha/SKILL.md": "alpha\n",
      ".git/HEAD": "ref: refs/heads/main\n",
    });
    const deps: SkillLibraryMoveDeps = {
      async rename() {
        const error = new Error("cross-device link") as NodeJS.ErrnoException;
        error.code = "EXDEV";
        throw error;
      },
      async copyDir() {
        throw new Error("disk full during copy");
      },
    };
    const result = await moveSkillInLibrary(
      database as never,
      "skill-2",
      { targetRootId: "root-b", opsRoot },
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      deps,
    );
    expect(result.status).toBe("COPY_FAILED");
    // Source untouched, no residue at the target.
    expect(fs.readFileSync(path.join(repo, "skills/alpha/SKILL.md"), "utf8")).toBe("alpha\n");
    expect(fs.existsSync(path.join(targetRoot, "Skills"))).toBe(false);
    // The journal is cleaned with the failed attempt.
    expect(
      fs.existsSync(path.join(opsRoot, "skill-library-moves")),
    ).toBe(false);
  });

  it("keeps the source when cross-volume verification fails", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(repo, {
      "skills/alpha/SKILL.md": "alpha\n",
      ".git/HEAD": "ref: refs/heads/main\n",
    });
    const deps: SkillLibraryMoveDeps = {
      async rename() {
        const error = new Error("cross-device link") as NodeJS.ErrnoException;
        error.code = "EXDEV";
        throw error;
      },
      async copyDir(src, dest) {
        fs.cpSync(src, dest, { recursive: true });
        // Corrupt the copy: verification must catch it.
        fs.writeFileSync(path.join(dest, "skills/alpha/SKILL.md"), "tampered\n");
      },
    };
    const result = await moveSkillInLibrary(
      database as never,
      "skill-2",
      { targetRootId: "root-b", opsRoot },
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      deps,
    );
    expect(result.status).toBe("VERIFY_FAILED");
    expect(fs.readFileSync(path.join(repo, "skills/alpha/SKILL.md"), "utf8")).toBe("alpha\n");
    expect(fs.existsSync(path.join(targetRoot, "Skills"))).toBe(false);
  });

  it("resumes a pending cross-volume move: verified target deletes the source", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(repo, {
      "skills/alpha/SKILL.md": "alpha\n",
      ".git/HEAD": "ref: refs/heads/main\n",
    });
    const journal = {
      moveId: "move-1",
      skillId: "skill-2",
      sourceRootId: "root-a",
      targetRootId: "root-b",
      sourcePath: repo,
      targetPath: path.join(targetRoot, "Skills"),
      stagePath: path.join(targetRoot, ".Skills.moving-xyz"),
      phase: "copied",
    };
    fs.mkdirSync(path.join(opsRoot, "skill-library-moves"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(opsRoot, "skill-library-moves", "move-1.json"),
      JSON.stringify(journal),
    );
    // The verified copy sits at the stage path (copy done, rename pending).
    fs.cpSync(repo, journal.stagePath, { recursive: true });

    const resumed = await resumePendingSkillMoves(
      database as never,
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      opsRoot,
      defaultDeps(),
    );
    expect(resumed.completed).toBe(1);
    expect(fs.existsSync(path.join(targetRoot, "Skills", ".git"))).toBe(true);
    expect(fs.existsSync(repo)).toBe(false);
    expect(
      fs.existsSync(path.join(opsRoot, "skill-library-moves", "move-1.json")),
    ).toBe(false);
  });

  it("resumes a pending move whose verification fails: target cleaned, source kept", async () => {
    const repo = path.join(sourceRoot, "Skills");
    seedDir(repo, {
      "skills/alpha/SKILL.md": "alpha\n",
      ".git/HEAD": "ref: refs/heads/main\n",
    });
    const journal = {
      moveId: "move-2",
      skillId: "skill-2",
      sourceRootId: "root-a",
      targetRootId: "root-b",
      sourcePath: repo,
      targetPath: path.join(targetRoot, "Skills"),
      stagePath: path.join(targetRoot, ".Skills.moving-xyz"),
      phase: "copied",
    };
    fs.mkdirSync(path.join(opsRoot, "skill-library-moves"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(opsRoot, "skill-library-moves", "move-2.json"),
      JSON.stringify(journal),
    );
    // The staged copy is corrupt.
    fs.cpSync(repo, journal.stagePath, { recursive: true });
    fs.writeFileSync(
      path.join(journal.stagePath, "skills/alpha/SKILL.md"),
      "corrupt\n",
    );

    const resumed = await resumePendingSkillMoves(
      database as never,
      [
        { id: "root-a", path: sourceRoot },
        { id: "root-b", path: targetRoot },
      ],
      opsRoot,
      defaultDeps(),
    );
    expect(resumed.discarded).toBe(1);
    // Source untouched, stage cleaned.
    expect(fs.readFileSync(path.join(repo, "skills/alpha/SKILL.md"), "utf8")).toBe("alpha\n");
    expect(fs.existsSync(journal.stagePath)).toBe(false);
    expect(
      fs.existsSync(path.join(opsRoot, "skill-library-moves", "move-2.json")),
    ).toBe(false);
  });

  it("rejects unknown skills and unknown target roots", async () => {
    await expect(
      moveSkillInLibrary(
        database as never,
        "ghost",
        { targetRootId: "root-b", opsRoot },
        [
          { id: "root-a", path: sourceRoot },
          { id: "root-b", path: targetRoot },
        ],
        defaultDeps(),
      ),
    ).rejects.toThrowError(/skill/i);
    await expect(
      moveSkillInLibrary(
        database as never,
        "skill-1",
        { targetRootId: "root-x", opsRoot },
        [
          { id: "root-a", path: sourceRoot },
        ],
        defaultDeps(),
      ),
    ).rejects.toThrowError(/root/i);
  });
});
