import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

import type { Database } from "@agentshub/db";
import { SkillLibraryDB, closeDatabase, initDatabase } from "@agentshub/db";

import {
  readSkillGitState,
  runSkillGitFetch,
  runSkillGitFastForward,
} from "../../../src/main/services/skill-git-service";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function gitOutput(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

describe("skill git service", () => {
  let tmpRoot: string;
  let db: Database.Database;
  let bare: string;
  let remoteWork: string;
  let repoDir: string;
  const skillId = "skill-git-svc-1";

  beforeEach(() => {
    vi.resetModules();
    closeDatabase();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-git-svc-"));
    db = initDatabase(path.join(tmpRoot, "prompthub.db"));

    bare = path.join(tmpRoot, "origin.git");
    run(tmpRoot, ["init", "--bare", "-b", "main", bare]);
    remoteWork = path.join(tmpRoot, "seed");
    fs.mkdirSync(remoteWork);
    run(remoteWork, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(remoteWork, "SKILL.md"), "v1\n");
    run(remoteWork, ["add", "."]);
    run(remoteWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "s"]);
    run(remoteWork, ["remote", "add", "origin", bare]);
    run(remoteWork, ["push", "-q", "origin", "main"]);

    repoDir = path.join(tmpRoot, "library", "git-skill");
    fs.mkdirSync(path.dirname(repoDir), { recursive: true });
    execFileSync("git", ["clone", "--", bare, repoDir]);

    new SkillLibraryDB(db).insertLibraryRow({
      id: skillId,
      name: "git-skill",
      library_root_id: "root-1",
      library_path: "git-skill",
      repo_kind: "git",
      local_repo_path: repoDir,
    });
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function persistedGitStatus(): { git_status: string | null; checked_at: number | null } {
    const row = db
      .prepare("SELECT git_status, git_status_checked_at FROM skills WHERE id = ?")
      .get(skillId) as { git_status: string | null; git_status_checked_at: number | null };
    return { git_status: row.git_status, checked_at: row.git_status_checked_at };
  }

  it("reads state and persists git_status with a timestamp", async () => {
    const payload = await readSkillGitState(db, skillId);
    expect(payload?.state).toMatchObject({ branch: "main", dirtyCount: 0 });
    expect(payload?.gitStatusCheckedAt).toBeGreaterThan(0);
    expect(JSON.parse(payload!.gitStatus)).toMatchObject({ branch: "main" });

    const persisted = persistedGitStatus();
    expect(persisted.git_status).not.toBeNull();
    expect(JSON.parse(persisted.git_status!)).toMatchObject({
      branch: "main",
      dirtyCount: 0,
    });
    expect(persisted.checked_at).toBe(payload?.gitStatusCheckedAt);
  });

  it("fetches the remote, reports the outcome and persists it", async () => {
    fs.writeFileSync(path.join(remoteWork, "SKILL.md"), "v2\n");
    run(remoteWork, ["add", "."]);
    run(remoteWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "v2"]);
    run(remoteWork, ["push", "-q", "origin", "main"]);

    const payload = await runSkillGitFetch(db, skillId);
    expect(payload?.fetch).toMatchObject({
      status: "update-available",
    });
    expect(payload?.state?.behind).toBeGreaterThan(0);
    expect(JSON.parse(persistedGitStatus().git_status!)).toMatchObject({
      behind: payload?.state?.behind,
    });
  });

  it("fast-forwards, refreshes projection inputs and persists a clean state", async () => {
    fs.writeFileSync(path.join(remoteWork, "SKILL.md"), "v2\n");
    run(remoteWork, ["add", "."]);
    run(remoteWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "v2"]);
    run(remoteWork, ["push", "-q", "origin", "main"]);

    const result = await runSkillGitFastForward(db, skillId);
    expect(result?.status).toBe("updated");
    expect(fs.readFileSync(path.join(repoDir, "SKILL.md"), "utf8")).toBe("v2\n");

    const persisted = JSON.parse(persistedGitStatus().git_status ?? "{}");
    expect(persisted).toMatchObject({ behind: 0, dirtyCount: 0 });
    expect(gitOutput(repoDir, ["rev-parse", "HEAD"])).toBe(
      gitOutput(bare, ["rev-parse", "main"]),
    );
  });

  it("refuses a conflicting fast-forward and leaves the working tree verbatim", async () => {
    fs.writeFileSync(path.join(repoDir, "SKILL.md"), "local edit\n");
    fs.writeFileSync(path.join(remoteWork, "SKILL.md"), "remote v2\n");
    run(remoteWork, ["add", "."]);
    run(remoteWork, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "v2"]);
    run(remoteWork, ["push", "-q", "origin", "main"]);

    const result = await runSkillGitFastForward(db, skillId);
    expect(result?.status).toBe("local-changes-conflict");
    expect(fs.readFileSync(path.join(repoDir, "SKILL.md"), "utf8")).toBe(
      "local edit\n",
    );
  });

  it("returns null for a non-git library row", async () => {
    new SkillLibraryDB(db).updateLibraryDerivedColumns(skillId, {
      repo_kind: "directory",
    });
    const payload = await readSkillGitState(db, skillId);
    expect(payload).toBeNull();
  });
});
