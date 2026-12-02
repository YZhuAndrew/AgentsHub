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
import type { SkillLibraryGitStatusPayload } from "@agentshub/shared/types";

import { getSkillLibraryDb } from "./skill-library-resolve";
import { scheduleSafetyScan } from "./skill-distribute-guard";

/**
 * IPC payload contract lives in `packages/shared/types`; the core git types
 * produced here are structurally identical to its `SkillLibraryGitState`.
 * IPC 载荷契约放在 packages/shared/types；此处产出的核心 git 类型与其
 * SkillLibraryGitState 结构一致。
 */
export type LibraryGitStatusPayload = SkillLibraryGitStatusPayload;

interface ResolvedLibraryGitRepo {
  handle: Database.Database;
  repoDir: string;
}

function resolveLibraryGitRepo(
  rawDb: Database.Database,
  skillId: string,
): ResolvedLibraryGitRepo | null {
  const handle = getSkillLibraryDb() ?? rawDb;
  const row = new SkillLibraryDB(handle).getLibraryRowById(skillId);
  if (!row || row.repo_kind !== "git" || !row.local_repo_path) return null;
  return { handle, repoDir: row.local_repo_path };
}

/**
 * Persist the git state into the library-owned status columns so list
 * badges survive restarts without re-running git (DES-SKL-010).
 * 将 git 状态写入库方拥有的状态列，徽标重启后无需重跑 git（DES-SKL-010）。
 */
function persistGitStatus(
  handle: Database.Database,
  skillId: string,
  state: GitRepoState,
): { gitStatus: string; checkedAt: number } {
  const gitStatus = JSON.stringify(state);
  const checkedAt = Date.now();
  new SkillLibraryDB(handle).updateGitStatus(
    skillId,
    gitStatus,
    checkedAt,
    state.headCommit,
  );
  return { gitStatus, checkedAt };
}

/** Library-mode skill git IPC services. 库模式的技能 git IPC 服务。 */
export async function readSkillGitState(
  rawDb: Database.Database,
  skillId: string,
): Promise<LibraryGitStatusPayload | null> {
  const resolved = resolveLibraryGitRepo(rawDb, skillId);
  if (!resolved) return null;
  const state = await readGitRepoState({ repoDir: resolved.repoDir });
  const { gitStatus, checkedAt } = persistGitStatus(
    resolved.handle,
    skillId,
    state,
  );
  return {
    skillId,
    state,
    gitStatus,
    gitStatusCheckedAt: checkedAt,
    remoteHeadCommit: state.headCommit,
  };
}

export async function runSkillGitFetch(
  rawDb: Database.Database,
  skillId: string,
): Promise<LibraryGitStatusPayload | null> {
  const resolved = resolveLibraryGitRepo(rawDb, skillId);
  if (!resolved) return null;
  const fetchOutcome = await fetchRemote({ repoDir: resolved.repoDir });
  const state = await readGitRepoState({ repoDir: resolved.repoDir });
  const { gitStatus, checkedAt } = persistGitStatus(
    resolved.handle,
    skillId,
    state,
  );
  return {
    skillId,
    state,
    gitStatus,
    gitStatusCheckedAt: checkedAt,
    remoteHeadCommit: state.headCommit,
    fetch: fetchOutcome,
  };
}

export async function runSkillGitFastForward(
  rawDb: Database.Database,
  skillId: string,
): Promise<FastForwardResult | null> {
  const resolved = resolveLibraryGitRepo(rawDb, skillId);
  if (!resolved) return null;
  const result = await fastForwardUpdate({ repoDir: resolved.repoDir });
  // Record the outcome either way: the persisted status is the honest
  // post-attempt state the badges render.
  // 无论结果如何都记录：持久化状态就是徽标呈现的如实状态。
  const state = await readGitRepoState({ repoDir: resolved.repoDir });
  persistGitStatus(resolved.handle, skillId, state);
  if (result.status === "updated") {
    scheduleSafetyScan(rawDb, skillId, resolved.repoDir, "");
  }
  return result;
}
