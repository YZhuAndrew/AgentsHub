import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

import { closeDatabase, initDatabase } from "@agentshub/db";
import DatabaseAdapter from "../../../src/main/database/sqlite";

describe("database connection pragma tuning", () => {
  let pragmaSpy: ReturnType<typeof vi.spyOn>;
  const tempDirs: string[] = [];

  beforeEach(() => {
    pragmaSpy = vi.spyOn(DatabaseAdapter.prototype, "pragma");
  });

  afterEach(() => {
    pragmaSpy.mockRestore();
    closeDatabase();
    for (const directory of tempDirs.splice(0)) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  function createDatabasePath(): string {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-pragma-tune-"),
    );
    tempDirs.push(root);
    return path.join(root, "prompthub.db");
  }

  it("configures the page cache ceiling and in-memory temp store on open", () => {
    const database = initDatabase(createDatabasePath());

    expect(
      database.pragma("cache_size") as Array<{ cache_size: number }>,
    ).toEqual([{ cache_size: -65536 }]);
    expect(database.pragma("temp_store") as Array<{ temp_store: number }>).toEqual(
      [{ temp_store: 2 }],
    );
    // Durability decisions stay untouched.
    expect(
      database.pragma("synchronous") as Array<{ synchronous: number }>,
    ).toEqual([{ synchronous: 2 }]);
    expect(
      database.pragma("journal_mode") as Array<{ journal_mode: string }>,
    ).toEqual([{ journal_mode: "delete" }]);
  });

  it("issues each tuning pragma exactly once per open", () => {
    initDatabase(createDatabasePath());

    const cacheSizeSets = pragmaSpy.mock.calls.filter(
      ([source]) => source === "cache_size = -65536",
    );
    const tempStoreSets = pragmaSpy.mock.calls.filter(
      ([source]) => source === "temp_store = MEMORY",
    );
    expect(cacheSizeSets).toHaveLength(1);
    expect(tempStoreSets).toHaveLength(1);
  });
});
