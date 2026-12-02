import * as fs from "node:fs";
import * as path from "node:path";

import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import { parseGitRepo } from "@agentshub/shared/utils/git-repo";
import type {
  SkillRepoPublishProgressDetail,
  SkillRepoPublishRequest,
} from "@agentshub/shared/types";

import {
  resolveLibrarySkillGitTarget,
  type LibrarySkillGitTarget,
} from "../../services/skill-library-resolve";
import {
  previewSkillRepoPublish,
  publishSkillToGitRepo,
  SkillRepoPublishError,
  type SkillRepoPublishGitTarget,
} from "../../services/skill-repo-publish";
import { runGit } from "@agentshub/core";
import { resolveRepoPath, type SkillIPCContext } from "./shared";

const PROGRESS_MESSAGES: Record<
  SkillRepoPublishProgressDetail["phase"],
  string
> = {
  cloning: "Cloning source repository",
  comparing: "Comparing local skill with repository",
  committing: "Committing local changes",
  pushing: "Pushing to repository",
};

/**
 * Build a never-throwing progress sender for the publish flow. Mirrors
 * `createSkillProgressSender` but with the publish phase vocabulary.
 */
function createPublishProgressSender(
  event: Electron.IpcMainInvokeEvent,
  requestId: string | undefined,
): ((phase: SkillRepoPublishProgressDetail["phase"], clonePercent?: number) => void) | undefined {
  if (!requestId || !event?.sender) return undefined;
  const sender = event.sender;
  return (phase, clonePercent) => {
    const payload: SkillRepoPublishProgressDetail = {
      phase,
      message: PROGRESS_MESSAGES[phase],
      ...(typeof clonePercent === "number" ? { clonePercent } : {}),
      requestId,
    };
    try {
      sender.send(IPC_CHANNELS.SKILL_REPO_PUBLISH_PROGRESS, payload);
    } catch {
      // Renderer may be gone; progress must never affect the operation.
    }
  };
}

function requireNonEmptySkillId(
  request: unknown,
  channel: string,
): string {
  const skillId =
    request && typeof request === "object" && !Array.isArray(request)
      ? (request as { skillId?: unknown }).skillId
      : undefined;
  if (typeof skillId !== "string" || skillId.trim() === "") {
    throw new Error(`${channel} requires a non-empty skillId field`);
  }
  return skillId;
}

function isGitRepository(repoDir: string): boolean {
  try {
    return fs.statSync(path.join(repoDir, ".git")).isDirectory();
  } catch {
    // A plain file `.git` also marks a worktree; accept either.
    return fs.existsSync(path.join(repoDir, ".git"));
  }
}

/** Best-effort origin URL when the row carries no parsable source_url. */
async function resolveOriginUrl(repoDir: string): Promise<string | undefined> {
  try {
    const result = await runGit(["remote", "get-url", "origin"], {
      cwd: repoDir,
      timeoutMs: 10_000,
    });
    const url = result.stdout.trim();
    return url || undefined;
  } catch {
    return undefined;
  }
}

async function resolveLibraryPublishTarget(
  db: SkillIPCContext["db"],
  skillId: string,
): Promise<{ skill: ReturnType<SkillIPCContext["db"]["getById"]>; target: SkillRepoPublishGitTarget }> {
  const skill = db.getById(skillId);
  if (!skill) {
    throw new SkillRepoPublishError(
      "LOCAL_DIR_MISSING",
      `Skill not found: ${skillId}`,
    );
  }
  await resolveRepoPath(db, skillId);
  const libraryTarget: LibrarySkillGitTarget | null =
    resolveLibrarySkillGitTarget(skillId);
  if (!libraryTarget) {
    throw new SkillRepoPublishError(
      "INVALID_DIRECTORY",
      `Skill ${skillId} is not bound to an active skill library directory; publishing requires a skill directory inside the skill library`,
    );
  }
  if (!isGitRepository(libraryTarget.repoDir)) {
    throw new SkillRepoPublishError(
      "INVALID_DIRECTORY",
      `Skill ${skillId} lives in a plain directory without a git repository; link a remote first to publish`,
    );
  }
  const repositoryUrl =
    (libraryTarget.sourceUrl
      ? parseGitRepo(libraryTarget.sourceUrl)?.repositoryUrl
      : undefined) ?? (await resolveOriginUrl(libraryTarget.repoDir));
  return {
    skill,
    target: {
      localDir: libraryTarget.localDir,
      repoDir: libraryTarget.repoDir,
      subDirectory: libraryTarget.subDirectory,
      ...(libraryTarget.sourceBranch
        ? { branch: libraryTarget.sourceBranch }
        : {}),
      ...(repositoryUrl ? { remoteUrl: repositoryUrl } : {}),
    },
  };
}

/** Register the local → git-source sync-back (publish) handlers. */
export function registerSkillRepoPublishHandlers({
  db,
}: SkillIPCContext): void {
  ipcMain.handle(
    IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
    async (_event, request: unknown) => {
      const skillId = requireNonEmptySkillId(
        request,
        IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
      );
      const { skill, target } = await resolveLibraryPublishTarget(db, skillId);
      return previewSkillRepoPublish({ skill, target });
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_PUBLISH_TO_REPO,
    async (event, request: unknown) => {
      const skillId = requireNonEmptySkillId(
        request,
        IPC_CHANNELS.SKILL_PUBLISH_TO_REPO,
      );
      const publishRequest =
        (request as SkillRepoPublishRequest | null) ?? null;
      if (
        publishRequest?.message !== undefined &&
        typeof publishRequest.message !== "string"
      ) {
        throw new Error(
          `${IPC_CHANNELS.SKILL_PUBLISH_TO_REPO} requires message to be a string`,
        );
      }
      const requestId =
        typeof publishRequest?.requestId === "string"
          ? publishRequest.requestId
          : undefined;
      const { skill, target } = await resolveLibraryPublishTarget(db, skillId);
      const onProgress = createPublishProgressSender(event, requestId);
      return publishSkillToGitRepo(
        { skill, target, message: publishRequest?.message },
        onProgress,
      );
    },
  );
}
