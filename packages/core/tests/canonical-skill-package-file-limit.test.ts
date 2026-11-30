import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DatabaseAdapter, SCHEMA } from "@agentshub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CanonicalSkillDB } from "../src/canonical-skill-db";
import {
  DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES,
  getCanonicalSkillMaxPackageFileBytes,
  resetCanonicalSkillMaxPackageFileBytes,
  setCanonicalSkillMaxPackageFileBytes,
} from "../src/canonical-skill-library";
import { configureRuntimePaths, resetRuntimePaths } from "../src/runtime-paths";
import {
  writeCanonicalStorageAuthority,
  writeRuntimeLayoutState,
} from "../src";

const BYTES_PER_MB = 1024 * 1024;

describe("canonical Skill package single-file size limit", () => {
  let root: string;
  let database: DatabaseAdapter.Database;
  let skillDb: CanonicalSkillDB;
  let sourcePath: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "prompthub-skill-limit-"));
    configureRuntimePaths({ userDataPath: root });
    writeRuntimeLayoutState(root);
    writeCanonicalStorageAuthority(root, {
      consistencyId: "d".repeat(64),
      operationId: "canonical-skill-limit-test",
    });
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
    skillDb = new CanonicalSkillDB(database);
    sourcePath = path.join(root, "incoming-skill");
    fs.mkdirSync(sourcePath);
    fs.writeFileSync(path.join(sourcePath, "SKILL.md"), "# Limit\n");
  });

  afterEach(() => {
    resetCanonicalSkillMaxPackageFileBytes();
    database.close();
    resetRuntimePaths();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeSourceFile(relativePath: string, sizeBytes: number): void {
    const target = path.join(sourcePath, ...relativePath.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.alloc(sizeBytes));
  }

  function createSkillFromSource(name: string): ReturnType<
    CanonicalSkillDB["create"]
  > {
    return skillDb.create({
      name,
      protocol_type: "skill",
      content: "Limit",
      is_favorite: false,
      local_repo_path: sourcePath,
    });
  }

  it("defaults to 64 MB", () => {
    expect(DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES).toBe(64 * BYTES_PER_MB);
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(
      DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES,
    );
  });

  it("rejects a package with an oversized file and names the file, size, and limit", () => {
    writeSourceFile("cases/demo/demo.mp4", 70 * BYTES_PER_MB);

    expect(() => createSkillFromSource("oversized-media")).toThrowError(
      /Canonical Skill package file "cases\/demo\/demo\.mp4" \(70\.0 MB\) exceeds the single-file size limit \(64\.0 MB\)/,
    );
    const skillsRoot = path.join(root, "data", "skills");
    const leftovers = fs.existsSync(skillsRoot)
      ? fs.readdirSync(skillsRoot)
      : [];
    expect(leftovers).toEqual([]);
  });

  it("accepts a file exactly at the limit", () => {
    writeSourceFile("cases/demo/demo.mp4", DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES);

    const created = createSkillFromSource("at-limit-media");
    expect(
      fs.existsSync(
        path.join(root, "data", "skills", created.id, "files", "cases", "demo", "demo.mp4"),
      ),
    ).toBe(true);
  });

  it("publishes an oversized package after the limit is raised at runtime", () => {
    writeSourceFile("cases/demo/demo.mp4", 70 * BYTES_PER_MB);

    expect(() => createSkillFromSource("raised-limit-media")).toThrowError(
      /single-file size limit/,
    );

    setCanonicalSkillMaxPackageFileBytes(128 * BYTES_PER_MB);
    const created = createSkillFromSource("raised-limit-media");
    expect(
      fs.existsSync(
        path.join(root, "data", "skills", created.id, "files", "cases", "demo", "demo.mp4"),
      ),
    ).toBe(true);
  });

  it("rejects invalid runtime limit values", () => {
    for (const invalid of [Number.NaN, Infinity, -Infinity, 0, -1, 1023]) {
      expect(() => setCanonicalSkillMaxPackageFileBytes(invalid)).toThrowError(
        /Canonical Skill max package file bytes/,
      );
    }
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(
      DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES,
    );
  });

  it("reset restores the default limit", () => {
    setCanonicalSkillMaxPackageFileBytes(128 * BYTES_PER_MB);
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(128 * BYTES_PER_MB);
    resetCanonicalSkillMaxPackageFileBytes();
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(
      DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES,
    );
  });
});
