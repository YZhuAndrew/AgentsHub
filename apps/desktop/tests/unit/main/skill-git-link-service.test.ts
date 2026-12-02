import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

import type { Database } from "@agentshub/db";
import { SkillLibraryDB, closeDatabase, initDatabase } from "@agentshub/db";

import {
  linkSkillLibraryRemote,
  linkSkillLibraryRemotesBatch,
} from "../../../src/main/services/skill-git-link-service";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function gitOutput(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

describe("skill git link service", () => {
  let tmpRoot: string;
  let db: Database.Database;
  let bare: string;
  let skillDir: string;
  const skillId = "skill-link-1";

  beforeEach(() => {
    vi.resetModules();
    closeDatabase();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-git-link-"));
    db = initDatabase(path.join(tmpRoot, "prompthub.db"));

    bare = path.join(tmpRoot, "origin.git");
    run(tmpRoot, ["init", "--bare", "-b", "main", bare]);
    const seed = path.join(tmpRoot, "seed");
    fs.mkdirSync(seed);
    run(seed, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(seed, "SKILL.md"), "---\nname: linked\n---\n\nv1\n");
    run(seed, ["add", "."]);
    run(seed, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]);
    run(seed, ["remote", "add", "origin", bare]);
    run(seed, ["push", "-q", "origin", "main"]);

    skillDir = path.join(tmpRoot, "library", "linked");
    fs.mkdirSync(path.dirname(skillDir), { recursive: true });
    fs.mkdirSync(skillDir);
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: linked\n---\n\nlocal\n");

    new SkillLibraryDB(db).insertLibraryRow({
      id: skillId,
      name: "linked",
      library_root_id: "root-1",
      library_path: "linked",
      repo_kind: "directory",
      local_repo_path: skillDir,
    });
    // The migration-state gate used by resolveLibrarySkillGitTarget's
    // siblings: the service reads rows through SkillLibraryDB directly.
    db.run(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryRoots', ?)",
      JSON.stringify([{ id: "root-1", name: "lib", path: path.join(tmpRoot, "library"), isDefault: true }]),
    );
    db.run(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('skillLibraryMigrationState', 'completed')",
    );
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("links a plain directory and refreshes the row bindings", async () => {
    const result = await linkSkillLibraryRemote(db, skillId, { url: bare });
    expect(result.ok).toBe(true);
    expect(fs.existsSync(path.join(skillDir, ".git"))).toBe(true);
    // Existing files untouched; missing files restored.
    expect(fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8")).toBe(
      "---\nname: linked\n---\n\nlocal\n",
    );

    const row = new SkillLibraryDB(db).getLibraryRowById(skillId);
    expect(row?.repo_kind).toBe("git");
    expect(row?.source_url).toBe(bare);
    expect(row?.source_branch).toBe("main");
  });

  it("rejects an already-git directory and unknown skills", async () => {
    const already = await linkSkillLibraryRemote(db, skillId, { url: bare });
    expect(already.ok).toBe(true);
    const again = await linkSkillLibraryRemote(db, skillId, { url: bare });
    expect(again).toMatchObject({ ok: false, errorCode: "already-git" });

    const ghost = await linkSkillLibraryRemote(db, "ghost", { url: bare });
    expect(ghost).toMatchObject({ ok: false, errorCode: "skill-not-found" });
  });

  it("reports fetch failures without leaving a .git and stays retryable", async () => {
    const failed = await linkSkillLibraryRemote(db, skillId, {
      url: path.join(tmpRoot, "gone.git"),
    });
    expect(failed).toMatchObject({ ok: false, errorCode: "fetch-failed" });
    expect(fs.existsSync(path.join(skillDir, ".git"))).toBe(false);

    const retry = await linkSkillLibraryRemote(db, skillId, { url: bare });
    expect(retry.ok).toBe(true);
  });

  it("rejects empty urls and traversal-style branches", async () => {
    const noUrl = await linkSkillLibraryRemote(db, skillId, { url: "  " });
    expect(noUrl).toMatchObject({ ok: false, errorCode: "invalid-url" });
    const badBranch = await linkSkillLibraryRemote(db, skillId, {
      url: bare,
      branch: "../escape",
    });
    expect(badBranch).toMatchObject({ ok: false, errorCode: "invalid-branch" });
  });

  it("runs a batch with per-item reasons and bounded concurrency", async () => {
    // Second plain skill + one already-git skill.
    const dirB = path.join(tmpRoot, "library", "plain-b");
    fs.mkdirSync(dirB, { recursive: true });
    fs.writeFileSync(path.join(dirB, "SKILL.md"), "---\nname: plain-b\n---\n");
    new SkillLibraryDB(db).insertLibraryRow({
      id: "skill-link-2",
      name: "plain-b",
      library_root_id: "root-1",
      library_path: "plain-b",
      repo_kind: "directory",
      local_repo_path: dirB,
    });

    const results = await linkSkillLibraryRemotesBatch(db, [
      { skillId, url: bare },
      { skillId: "skill-link-2", url: bare },
      { skillId: "ghost", url: bare },
    ]);

    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({ skillId, ok: true });
    expect(results[1]).toMatchObject({ skillId: "skill-link-2", ok: true });
    expect(results[2]).toMatchObject({
      skillId: "ghost",
      ok: false,
      errorCode: "skill-not-found",
    });
    expect(
      new SkillLibraryDB(db).getLibraryRowById("skill-link-2")?.repo_kind,
    ).toBe("git");
    void gitOutput;
  });
});
