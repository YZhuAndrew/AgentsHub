import fs from "node:fs";
import path from "node:path";

import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";

import { resolveSkillLibraryPath } from "./skill-library-root";
import { readSkillLibraryRootsFromDb } from "./skill-library-root";

/**
 * Refresh one skill's derived index columns from its skill directory.
 * Library-bound rows follow the directory as truth: content mirrors
 * SKILL.md, the write target stays the directory, and a vanished directory
 * marks the row missing. Rows without a library binding are untouched.
 * 从技能目录刷新单个技能的派生索引列。绑定行以目录为真相：content 镜像
 * SKILL.md，写入目标就是目录本身，目录消失则标记缺失。未绑定行不受影响。
 */
export function refreshSkillProjection(
  db: Database.Database,
  skillId: string,
): void {
  const libraryDb = new SkillLibraryDB(db);
  const row = libraryDb.getLibraryRowById(skillId);
  if (!row) return;

  const root = readSkillLibraryRootsFromDb(db).find(
    (candidate) => candidate.id === row.library_root_id,
  );
  if (!root) {
    // The root was removed from the list: the directory is no longer
    // managed, so the row loses its active state but keeps its data.
    if (row.library_state === "active") {
      libraryDb.updateLibraryDerivedColumns(skillId, {
        library_state: "missing",
      });
    }
    return;
  }

  let directory: string;
  let content: string;
  try {
    directory = resolveSkillLibraryPath(root.path, row.library_path);
    content = fs.readFileSync(path.join(directory, "SKILL.md"), "utf8");
  } catch {
    if (row.library_state === "active") {
      libraryDb.updateLibraryDerivedColumns(skillId, {
        library_state: "missing",
      });
    }
    return;
  }

  const changed = (row.content ?? "") !== content;
  libraryDb.updateLibraryDerivedColumns(
    skillId,
    {
      content,
      library_state: "active",
      local_repo_path: directory,
    },
    { touchUpdatedAt: changed },
  );
}
