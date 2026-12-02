import type {
  Skill,
  SkillLibraryGitState,
  SkillLibraryGitStatusPayload,
} from "@agentshub/shared/types";

/**
 * Library-mode git update plumbing for the renderer: the skill directory is
 * the source of truth, so checks and updates go through the library git
 * channels (fetch + upstream comparison, ff-only update) instead of the
 * registry clone comparison.
 * 渲染层的库模式 git 更新管线：技能目录即真相，检查与更新走库 git 通道
 * （fetch + upstream 比较、ff-only 更新），不再走注册表克隆比对。
 */

export type LibraryGitBadgeKind =
  | "update-available"
  | "local-modified"
  | "conflict";

export type LibraryGitStateSnapshot = SkillLibraryGitState;
export type LibraryGitStatusPayload = SkillLibraryGitStatusPayload;

export function isLibraryGitSkill(skill: Skill | null | undefined): boolean {
  return Boolean(
    skill && skill.library_root_id && skill.repo_kind === "git",
  );
}

/**
 * Priority: merge-required (diverged) > local modifications > update
 * available. A dirty tree blocks a fast-forward only when it overlaps the
 * incoming change, but the badge always surfaces the state that needs a
 * human decision first.
 * 优先级：需要合并（分叉）> 有本地修改 > 有更新。脏工作树只在与远端改动
 * 相交时阻挡快进，但徽标始终优先呈现需要人来决策的状态。
 */
export function deriveLibraryGitBadgeKind(
  state: LibraryGitStateSnapshot,
): LibraryGitBadgeKind | null {
  if (state.ahead > 0 && state.behind > 0) return "conflict";
  if (state.dirtyCount > 0) return "local-modified";
  if (state.behind > 0) return "update-available";
  return null;
}

/** Parse the persisted `git_status` column; null when absent/malformed. */
export function parsePersistedGitStatus(
  gitStatus: string | undefined,
): LibraryGitStateSnapshot | null {
  if (!gitStatus) return null;
  try {
    const parsed = JSON.parse(gitStatus) as Partial<LibraryGitStateSnapshot>;
    if (
      typeof parsed.branch !== "string" ||
      typeof parsed.ahead !== "number" ||
      typeof parsed.behind !== "number" ||
      typeof parsed.dirtyCount !== "number"
    ) {
      return null;
    }
    return {
      branch: parsed.branch,
      // Rows persisted before this field existed carry no headCommit; an
      // empty value keeps the snapshot shape intact.
      // 早于该字段落盘的行没有 headCommit；空值保持快照形状完整。
      headCommit: typeof parsed.headCommit === "string" ? parsed.headCommit : "",
      ahead: parsed.ahead,
      behind: parsed.behind,
      dirtyCount: parsed.dirtyCount,
    };
  } catch {
    return null;
  }
}

/**
 * Badge source for one library git skill: a routed update-check status wins
 * (freshest), otherwise the persisted git_status column so badges survive
 * restarts without re-running git.
 * 单个库 git 技能的徽标来源：路由后的检查状态优先（最新），否则退回
 * 持久化的 git_status 列，徽标重启后无需重跑 git。
 */
export function getLibraryGitBadgeKind(
  skill: Skill,
  routedStatus?: string,
): LibraryGitBadgeKind | null {
  if (
    skill.library_state === "missing" ||
    skill.library_state === "unavailable"
  ) {
    return null;
  }
  if (
    routedStatus === "update-available" ||
    routedStatus === "local-modified" ||
    routedStatus === "conflict"
  ) {
    return routedStatus;
  }
  const persisted = parsePersistedGitStatus(skill.git_status);
  return persisted ? deriveLibraryGitBadgeKind(persisted) : null;
}

/**
 * Badge map for the skill list: library git skills keyed by id with their
 * badge kind (update-available / local-modified / conflict).
 * 技能列表的徽标映射：库 git 技能按 id 标注（有更新 / 有本地修改 / 需要合并）。
 */
export function buildLibraryGitBadgeMap(
  skills: Skill[],
  routedStatuses: Record<string, string>,
): Map<string, LibraryGitBadgeKind> {
  const map = new Map<string, LibraryGitBadgeKind>();
  for (const skill of skills) {
    if (!isLibraryGitSkill(skill)) continue;
    const kind = getLibraryGitBadgeKind(skill, routedStatuses[skill.id]);
    if (kind) map.set(skill.id, kind);
  }
  return map;
}

/**
 * Map a fetch payload into an update-check status. Fetch-level failure wins
 * (honest source reporting), then the state snapshot decides.
 * 将 fetch 结果映射为检查状态。fetch 本身失败优先（如实上报来源），其后
 * 由状态快照决定。
 */
export function deriveLibraryGitCheckStatus(
  payload: LibraryGitStatusPayload | null,
): {
  status:
    | "up-to-date"
    | "update-available"
    | "local-modified"
    | "conflict"
    | "source-unavailable";
  fetchDetail?: string;
} {
  if (!payload?.state) return { status: "source-unavailable" };
  if (payload.fetch?.status === "source-unavailable") {
    return { status: "source-unavailable", fetchDetail: payload.fetch.detail };
  }
  const badge = deriveLibraryGitBadgeKind(payload.state);
  return {
    status: badge ?? "up-to-date",
  };
}
