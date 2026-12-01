import type { Database } from "@agentshub/db";
import {
  fetchRemote,
  fastForwardUpdate,
  readGitRepoState,
  type FetchUpdateResult,
  type FastForwardResult,
  type GitRepoState,
} from "@agentshub/core";
import { SkillLibraryDB } from "@agentshub/db";

import { getSkillLibraryDb } from "./skill-library-resolve";
import { scheduleSafetyScan } from "./skill-distribute-guard";

export interface LibraryGitStatusPayload {
  skillId: string;
  state: GitRepoState | null;
  gitStatus: string;
  gitStatusCheckedAt: number;
  remoteHeadCommit: string | null;
}

/** Library-mode skill git IPC services. 库模式的技能 git IPC 服务。 */
export async function readSkillGitState(
  rawDb: Database.Database,
  skillId: string,
): Promise<LibraryGitStatusPayload | null> {
  const handle = getSkillLibraryDb() ?? rawDb;
  const row = new SkillLibraryDB(handle).getLibraryRowById(skillId);
  if (!row || row.repo_kind !== "git") return null;
  const state = await readGitRepoState({
    repoDir: row.local_repo_path ?? "",
  });
  return {
    skillId,
    state,
    gitStatus: JSON.stringify(state),
    gitStatusCheckedAt: Date.now(),
    remoteHeadCommit: null,
  };
}

export async function runSkillGitFetch(
  rawDb: Database.Database,
  skillId: string,
): Promise<LibraryGitStatusPayload | null> {
  await readSkillGitState(rawDb, skillId);
  const row = new SkillLibraryDB(rawDb).getLibraryRowById(skillId);
  if (!row || !row.local_repo_path) return null;
  await fetchRemote({ repoDir: row.local_repo_path });
  return readSkillGitState(rawDb, skillId);
}

export async function runSkillGitFastForward(
  rawDb: Database.Database,
  skillId: string,
): Promise<FastForwardResult | null> {
  const row = new SkillLibraryDB(rawDb).getLibraryRowById(skillId);
  if (!row || !row.local_repo_path) return null;
  const result = await fastForwardUpdate({ repoDir: row.local_repo_path });
  if (result.status === "updated") {
    scheduleSafetyScan(rawDb, skillId, row.local_repo_path, "");
  }
  return result;
}
