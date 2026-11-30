import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase, SkillLibraryDB } from "@agentshub/db";
import { CanonicalSkillDB } from "@agentshub/core";

import {
  isSkillLibraryManagedPath,
  resolveLibrarySkillDirectory,
  setSkillLibraryDbAccessor,
} from "../../../src/main/services/skill-library-resolve";
import { ensureLocalRepoPath, resolveRepoPath } from "../../../src/main/ipc/skill/shared";

const BOUND_ID = "11111111-1111-4111-8111-111111111111";

describe("skill library resolution (main)", () => {
  let root: string;
  let libraryDir: string;
  let rawDb: Database.Database;

  beforeEach(() => {
    closeDatabase();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-resolve-"));
    libraryDir = path.join(root, "library");
    fs.mkdirSync(path.join(libraryDir, "bound"), { recursive: true });
    fs.writeFileSync(
      path.join(libraryDir, "bound", "SKILL.md"),
      "# bound\n",
    );
    rawDb = initDatabase(path.join(root, "prompthub.db"));
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_r", path: libraryDir, addedAt: "" }]),
      );
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
    const libraryDb = new SkillLibraryDB(rawDb);
    libraryDb.insertLibraryRow({
      id: BOUND_ID,
      name: "bound",
      content: "# bound\n",
      library_root_id: "lib_r",
      library_path: "bound",
      library_state: "active",
      local_repo_path: path.join(libraryDir, "bound"),
    });
    setSkillLibraryDbAccessor(() => rawDb);
  });

  afterEach(() => {
    setSkillLibraryDbAccessor(null);
    closeDatabase();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("resolves a library-bound row to its directory", () => {
    expect(resolveLibrarySkillDirectory(BOUND_ID)).toBe(
      path.join(libraryDir, "bound"),
    );
  });

  it("returns null for rows without a library binding", () => {
    rawDb
      .prepare(
        "INSERT INTO skills (id, name, description, content, protocol_type, version, author, tags, is_favorite, created_at, updated_at) VALUES (?, ?, '', '', 'standard', '', '', '[]', 0, 1, 1)",
      )
      .run("99999999-9999-4999-8999-999999999999", "legacy");
    expect(
      resolveLibrarySkillDirectory("99999999-9999-4999-8999-999999999999"),
    ).toBeNull();
  });

  it("returns null when the library is not the active authority", () => {
    rawDb
      .prepare("UPDATE settings SET value = ? WHERE key = ?")
      .run(JSON.stringify("not-started"), "skillLibraryMigrationState");
    expect(resolveLibrarySkillDirectory(BOUND_ID)).toBeNull();
    expect(isSkillLibraryManagedPath(libraryDir)).toBe(false);
  });

  it("returns null when the bound path no longer resolves safely", () => {
    fs.rmSync(path.join(libraryDir, "bound"), { recursive: true });
    expect(resolveLibrarySkillDirectory(BOUND_ID)).toBeNull();
  });

  it("classifies managed paths only inside configured roots", () => {
    expect(isSkillLibraryManagedPath(path.join(libraryDir, "bound"))).toBe(
      true,
    );
    expect(isSkillLibraryManagedPath(libraryDir)).toBe(true);
    expect(isSkillLibraryManagedPath(root)).toBe(false);
    expect(
      isSkillLibraryManagedPath(path.join(root, "elsewhere", "skill")),
    ).toBe(false);
  });

  it("ensureLocalRepoPath and resolveRepoPath return the library directory", async () => {
    const skillDb = new CanonicalSkillDB(rawDb);
    await expect(ensureLocalRepoPath(skillDb, BOUND_ID)).resolves.toBe(
      path.join(libraryDir, "bound"),
    );
    await expect(resolveRepoPath(skillDb, BOUND_ID)).resolves.toBe(
      path.join(libraryDir, "bound"),
    );
  });

  it("exposes library projection fields on the Skill entity", async () => {
    const skillDb = new CanonicalSkillDB(rawDb);
    const skill = skillDb.getById(BOUND_ID);
    expect(skill).not.toBeNull();
    expect(skill?.library_state).toBe("active");
    expect(skill?.library_root_id).toBe("lib_r");
    expect(skill?.library_path).toBe("bound");
    expect(skill?.repo_kind).toBeUndefined();
    expect(skill?.library_disabled).toBe(false);
  });

  it("prefers the row binding over a stale local_repo_path", async () => {
    rawDb
      .prepare("UPDATE skills SET local_repo_path = ? WHERE id = ?")
      .run("/nonexistent/stale/workspace", BOUND_ID);
    const skillDb = new CanonicalSkillDB(rawDb);
    await expect(ensureLocalRepoPath(skillDb, BOUND_ID)).resolves.toBe(
      path.join(libraryDir, "bound"),
    );
    await expect(resolveRepoPath(skillDb, BOUND_ID)).resolves.toBe(
      path.join(libraryDir, "bound"),
    );
  });
});
