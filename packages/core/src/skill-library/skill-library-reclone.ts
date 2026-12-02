import path from "node:path";

import type { Database, SkillLibraryDB } from "@agentshub/db";

import { installToSkillLibrary, type LibraryGitDeps } from "./skill-library-install";
import { readSkillLibraryRootsFromDb } from "./skill-library-root";

export type SkillRecloneStatus =
  | "rebound"
  | "installed"
  | "clone-failed"
  | "target-conflict"
  | "refused";

export interface SkillRecloneResult {
  status: SkillRecloneStatus;
  skillId: string;
  rootId?: string;
  repoName?: string;
  libraryPath?: string;
  /** Machine-readable refusal/error code when status is refused. */
  errorCode?: string;
  detail?: string;
}

interface RecloneSourceRow {
  id: string;
  library_state: string | null;
  repo_kind: string | null;
  source_url: string | null;
  source_directory: string | null;
  source_branch: string | null;
}

interface RecloneDuplicateRow {
  id: string;
  name: string;
  description: string | null;
  content: string | null;
  version: string | null;
  name_source: string | null;
}

function trimSlashes(value: string): string {
  return value.replace(/^\/+|\/+$/g, "");
}

/**
 * Re-clone a library skill whose bound directory is gone ("missing" — a
 * restored manifest row or a locally deleted directory). Clones the
 * recorded git source into the user-chosen library root through
 * installToSkillLibrary, which never overwrites existing directories
 * (same-origin directories are reused; foreign same-name directories are
 * refused untouched). Afterwards the restored row is rebound onto the live
 * location so identity-linked data (AI analysis, workflows, favorites)
 * survives, and any scan-created duplicate row is folded back into it.
 * 重新克隆目录已丢失（"missing"——恢复来的清单行或本地删除）的技能库技
 * 能。经 installToSkillLibrary 把记录的 git 来源克隆进用户选择的库目录，
 * 该过程绝不覆盖已有目录（同源目录直接复用；异源同名目录原样拒绝）。
 * 成功后把恢复行重绑到存活位置，保住身份关联数据（AI 分析、工作流、
 * 收藏），并把扫描新建的重复行折回该行。
 */
export async function recloneSkillIntoLibrary(
  deps: LibraryGitDeps,
  input: { skillId: string; rootId?: string },
): Promise<SkillRecloneResult> {
  const { db } = deps;
  const row = db
    .prepare(
      `SELECT id, library_state, repo_kind, source_url, source_directory, source_branch
       FROM skills WHERE id = ?`,
    )
    .get(input.skillId) as RecloneSourceRow | undefined;
  if (!row) {
    return {
      status: "refused",
      skillId: input.skillId,
      errorCode: "not-found",
      detail: `No skill row exists for id ${input.skillId}`,
    };
  }
  if (row.repo_kind !== "git" || !row.source_url) {
    return {
      status: "refused",
      skillId: input.skillId,
      errorCode: "not-clonable",
      detail: "Only git-bound skills with a recorded source URL can re-clone",
    };
  }

  const install = await installToSkillLibrary(deps, {
    rootId: input.rootId,
    sourceUrl: row.source_url,
    deepPick: row.source_directory ? trimSlashes(row.source_directory) : undefined,
    branch: row.source_branch ?? undefined,
  });
  if (install.status === "clone-failed" || install.status === "target-conflict") {
    return {
      status: install.status,
      skillId: input.skillId,
      rootId: install.rootId,
      repoName: install.repoName,
      detail: `install ended with ${install.status}`,
    };
  }

  const inRepoPath = row.source_directory ? trimSlashes(row.source_directory) : "";
  const expectedLibraryPath = inRepoPath
    ? `${install.repoName}/${inRepoPath}`
    : install.repoName;
  if (!install.libraryPaths.includes(expectedLibraryPath)) {
    // The repo cloned, but this skill's sub-path is not part of it — leave
    // rows alone and let the caller explain.
    return {
      status: "installed",
      skillId: input.skillId,
      rootId: install.rootId,
      repoName: install.repoName,
      detail: `expected path ${expectedLibraryPath} was not found under the installed repo`,
    };
  }
  const rootPath = readSkillLibraryRootsFromDb(db).find(
    (root) => root.id === install.rootId,
  )?.path;
  if (!rootPath) {
    return {
      status: "refused",
      skillId: input.skillId,
      errorCode: "root-missing",
      detail: `Library root ${install.rootId} is not configured`,
    };
  }

  const rebind = db.transaction(() => {
    const duplicate = db
      .prepare(
        `SELECT id, name, description, content, version, name_source
         FROM skills WHERE library_root_id = ? AND library_path = ? AND id != ?`,
      )
      .get(
        install.rootId,
        expectedLibraryPath,
        input.skillId,
      ) as RecloneDuplicateRow | undefined;
    if (duplicate) {
      // The scan-created row carries the freshest on-disk metadata; fold it
      // into the restored row before deleting it.
      // 扫描新建的行带最新落盘元数据；删掉前先折入恢复行。
      db.run(
        `UPDATE skills
         SET name = ?, description = ?, content = ?, version = ?, name_source = ?
         WHERE id = ?`,
        duplicate.name,
        duplicate.description,
        duplicate.content,
        duplicate.version,
        duplicate.name_source,
        input.skillId,
      );
      db.run("DELETE FROM skills WHERE id = ?", duplicate.id);
    }
    db.run(
      `UPDATE skills
       SET library_root_id = ?, library_path = ?, library_state = 'active',
           local_repo_path = ?, repo_path = ?,
           git_status = NULL, git_status_checked_at = NULL, remote_head_commit = NULL,
           updated_at = ?
       WHERE id = ?`,
      install.rootId,
      expectedLibraryPath,
      path.join(rootPath, expectedLibraryPath),
      install.repoName,
      Date.now(),
      input.skillId,
    );
  });
  rebind();

  return {
    status: "rebound",
    skillId: input.skillId,
    rootId: install.rootId,
    repoName: install.repoName,
    libraryPath: expectedLibraryPath,
  };
}
