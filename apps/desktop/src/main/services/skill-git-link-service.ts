import * as path from "node:path";

import {
  linkSkillDirectoryToRemote,
} from "@agentshub/core";
import { parseGitRepo } from "@agentshub/shared/utils/git-repo";
import type {
  SkillLibraryLinkRemoteItemResult,
  SkillLibraryLinkRemoteRequest,
} from "@agentshub/shared/types";
import type { Database } from "@agentshub/db";
import { SkillLibraryDB } from "@agentshub/db";

import { scheduleSafetyScan } from "./skill-distribute-guard";
import { resolveLibrarySkillGitTarget } from "./skill-library-resolve";

const SAFE_BRANCH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
/** Batch link concurrency; DES-SKL-012 fixes it at 2. */
const BATCH_CONCURRENCY = 2;

export type SkillLinkRemoteErrorCode =
  | "invalid-url"
  | "invalid-branch"
  | "skill-not-found"
  | "already-git"
  | "fetch-failed"
  | "failed";

function sanitizeUrlForStorage(url: string): string {
  // A github tree URL collapses to the repository URL; anything else is
  // stored as given (trimmed).
  // github tree 地址折叠为仓库地址；其余按原样（去空白）存储。
  return parseGitRepo(url)?.repositoryUrl ?? url.trim();
}

function success(
  skillId: string,
  branch?: string,
): SkillLibraryLinkRemoteItemResult {
  return { skillId, ok: true, ...(branch ? { branch } : {}) };
}

function failure(
  skillId: string,
  errorCode: SkillLinkRemoteErrorCode,
  detail?: string,
): SkillLibraryLinkRemoteItemResult {
  return {
    skillId,
    ok: false,
    errorCode,
    ...(detail ? { detail } : {}),
  };
}

/**
 * Link one library skill's plain directory to a git remote (DES-SKL-012).
 * On success the row binding becomes a git checkout; on failure the core
 * rollback leaves a plain directory, so the call can simply be retried.
 * 将库绑定技能的普通目录关联到 git 远端（DES-SKL-012）。成功后行绑定为
 * git 检出；失败时核心回滚保留普通目录，可直接重试。
 */
export async function linkSkillLibraryRemote(
  db: Database.Database,
  skillId: string,
  input: { url: string; branch?: string },
): Promise<SkillLibraryLinkRemoteItemResult> {
  const url = typeof input.url === "string" ? input.url.trim() : "";
  if (!url) return failure(skillId, "invalid-url");
  const branch = input.branch?.trim();
  if (branch !== undefined && branch !== "" && !SAFE_BRANCH_PATTERN.test(branch)) {
    return failure(skillId, "invalid-branch");
  }
  const library = new SkillLibraryDB(db);
  const row = library.getLibraryRowById(skillId);
  if (!row) return failure(skillId, "skill-not-found");
  const target = resolveLibrarySkillGitTarget(skillId);
  // Prefer the row-resolved directory; fall back to the persisted binding.
  // 优先用行解析出的目录；回退到持久化的绑定。
  const repoDir =
    target && target.repoDir === target.localDir
      ? target.localDir
      : row.local_repo_path;
  if (!repoDir || !path.isAbsolute(repoDir)) {
    return failure(skillId, "skill-not-found");
  }
  // An already-git checkout does not need (and must not get) a re-link.
  // 已是 git 检出无需（也不允许）重新关联。
  if (row.repo_kind === "git") {
    return failure(skillId, "already-git");
  }

  const result = await linkSkillDirectoryToRemote(
    { repoDir },
    {
      url,
      ...(branch && branch !== "" ? { branch } : {}),
    },
  );
  if (result.status !== "linked") {
    return failure(
      skillId,
      result.status === "already-git"
        ? "already-git"
        : result.status === "fetch-failed"
          ? "fetch-failed"
          : "failed",
      result.detail,
    );
  }

  library.updateLibraryDerivedColumns(skillId, {
    repo_kind: "git",
    source_url: sanitizeUrlForStorage(url),
    source_branch: result.branch ?? null,
  });
  scheduleSafetyScan(db, skillId, repoDir, "");
  return success(skillId, result.branch);
}

/**
 * Batch link with bounded concurrency; every item reports its own outcome
 * so the caller can retry just the failures. Not a migration completion
 * condition (DES-SKL-012).
 * 批量关联，并发受限；逐项回传结果，调用方可只重试失败项。不作为迁移
 * 完成条件（DES-SKL-012）。
 */
export async function linkSkillLibraryRemotesBatch(
  db: Database.Database,
  requests: SkillLibraryLinkRemoteRequest[],
): Promise<SkillLibraryLinkRemoteItemResult[]> {
  const results: SkillLibraryLinkRemoteItemResult[] = new Array(
    requests.length,
  );
  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= requests.length) return;
      const request = requests[index];
      results[index] = await linkSkillLibraryRemote(db, request.skillId, {
        url: request.url,
        ...(request.branch !== undefined ? { branch: request.branch } : {}),
      });
    }
  }
  const limit = Math.max(1, Math.min(BATCH_CONCURRENCY, requests.length));
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
