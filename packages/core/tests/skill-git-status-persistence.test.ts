import {
  DatabaseAdapter,
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
  SkillDB,
  SkillLibraryDB,
  closeDatabase,
} from "@agentshub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let database: DatabaseAdapter;

beforeEach(() => {
  closeDatabase();
  database = new DatabaseAdapter(":memory:");
});

afterEach(() => {
  closeDatabase();
});

describe("skill git status persistence", () => {
  it("round-trips git_status columns through SkillLibraryDB and the Skill projection", () => {
    database.exec(SCHEMA_TABLES);
    database.exec(SCHEMA_INDEXES);
    const library = new SkillLibraryDB(database);
    library.insertLibraryRow({
      id: "skill-git-1",
      name: "git-skill",
      library_root_id: "root-1",
      library_path: "git-skill",
      repo_kind: "git",
    });

    const checkedAt = 1_700_000_000_000;
    const gitStatus = JSON.stringify({
      branch: "main",
      ahead: 1,
      behind: 2,
      dirtyCount: 0,
    });
    library.updateGitStatus("skill-git-1", gitStatus, checkedAt);

    const raw = database
      .prepare(
        "SELECT git_status, git_status_checked_at FROM skills WHERE id = ?",
      )
      .get("skill-git-1") as { git_status: string; git_status_checked_at: number };
    expect(raw.git_status).toBe(gitStatus);
    expect(raw.git_status_checked_at).toBe(checkedAt);

    // The full row projection exposes the persisted status so list badges
    // survive restarts without re-running git.
    // 完整行投影暴露持久化状态，徽标无需重跑 git 即可在重启后显示。
    const skill = new SkillDB(database).getById("skill-git-1");
    expect(skill?.git_status).toBe(gitStatus);
    expect(skill?.git_status_checked_at).toBe(checkedAt);
  });

  it("clears git status by writing nulls", () => {
    database.exec(SCHEMA_TABLES);
    database.exec(SCHEMA_INDEXES);
    const library = new SkillLibraryDB(database);
    library.insertLibraryRow({
      id: "skill-git-2",
      name: "git-skill-2",
      library_root_id: "root-1",
      library_path: "git-skill-2",
      repo_kind: "git",
    });
    library.updateGitStatus("skill-git-2", '{"ahead":0}', 123);
    library.updateGitStatus("skill-git-2", null, null);

    const raw = database
      .prepare("SELECT git_status, git_status_checked_at FROM skills WHERE id = ?")
      .get("skill-git-2") as {
      git_status: string | null;
      git_status_checked_at: number | null;
    };
    expect(raw.git_status).toBeNull();
    expect(raw.git_status_checked_at).toBeNull();
  });

  it("leaves git status untouched for ids outside the library", () => {
    database.exec(SCHEMA_TABLES);
    database.exec(SCHEMA_INDEXES);
    const library = new SkillLibraryDB(database);
    library.insertLibraryRow({
      id: "skill-git-3",
      name: "git-skill-3",
      library_root_id: "root-1",
      library_path: "git-skill-3",
    });
    // Unknown ids must not create rows or throw.
    library.updateGitStatus("no-such-id", "{}", 1);
    const raw = database
      .prepare("SELECT COUNT(*) AS count FROM skills")
      .get() as { count: number };
    expect(raw.count).toBe(1);
    void library;
  });
});
