import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase } from "@agentshub/db";

import { resolveRepoBasePath } from "../../../src/main/services/skill-installer-internal";
import { setSkillLibraryDbAccessor } from "../../../src/main/services/skill-library-resolve";

describe("by-path boundary in library mode", () => {
  let root: string;
  let libraryDir: string;
  let rawDb: Database.Database;

  beforeEach(() => {
    closeDatabase();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-boundary-"));
    libraryDir = path.join(root, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    rawDb = initDatabase(path.join(root, "prompthub.db"));
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_b", path: libraryDir, addedAt: "" }]),
      );
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
    setSkillLibraryDbAccessor(() => rawDb);
  });

  afterEach(() => {
    setSkillLibraryDbAccessor(null);
    closeDatabase();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("accepts paths inside a library root when the library is active", async () => {
    const target = path.join(libraryDir, "repo");
    const { resolvedBasePath } = await resolveRepoBasePath(target, {
      ensureExists: true,
    });
    expect(resolvedBasePath).toBe(target);
    expect(fs.existsSync(target)).toBe(true);
  });

  it("rejects traversal outside every library root", async () => {
    await expect(
      resolveRepoBasePath(path.join(libraryDir, "repo", "..", "..", "escape")),
    ).rejects.toThrow(/traversal/i);
  });

  it("keeps the legacy containment when the library is inactive", async () => {
    rawDb
      .prepare("UPDATE settings SET value = ? WHERE key = ?")
      .run(JSON.stringify("not-started"), "skillLibraryMigrationState");
    await expect(resolveRepoBasePath(libraryDir)).rejects.toThrow(
      /outside skills directory/i,
    );
  });
});
