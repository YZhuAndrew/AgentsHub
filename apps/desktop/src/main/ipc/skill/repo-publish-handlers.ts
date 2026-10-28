import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import type {
  SkillRepoPublishProgressDetail,
  SkillRepoPublishRequest,
} from "@agentshub/shared/types";

import { SkillInstaller } from "../../services/skill-installer";
import {
  previewSkillRepoPublish,
  publishSkillToGitRepo,
  SkillRepoPublishError,
} from "../../services/skill-repo-publish";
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

async function resolveManagedSkillRepoDir(
  db: SkillIPCContext["db"],
  skillId: string,
): Promise<string> {
  const skill = db.getById(skillId);
  if (!skill) {
    throw new SkillRepoPublishError(
      "LOCAL_DIR_MISSING",
      `Skill not found: ${skillId}`,
    );
  }
  const localDir = await resolveRepoPath(db, skillId);
  if (!localDir) {
    throw new SkillRepoPublishError(
      "LOCAL_DIR_MISSING",
      `Unable to resolve the local skill directory for skill ${skillId}`,
    );
  }
  if (!SkillInstaller.isManagedRepoPath(localDir)) {
    throw new SkillRepoPublishError(
      "LINKED_LOCAL_UNSUPPORTED",
      `Skill ${skillId} is linked to an external directory; publishing back to GitHub is only supported for skills stored in the managed skill library`,
    );
  }
  return localDir;
}

/** Register the local → GitHub sync-back (publish) handlers. */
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
      const localDir = await resolveManagedSkillRepoDir(db, skillId);
      const skill = db.getById(skillId);
      if (!skill) {
        throw new SkillRepoPublishError(
          "LOCAL_DIR_MISSING",
          `Skill not found: ${skillId}`,
        );
      }
      return previewSkillRepoPublish({ skill, localDir });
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
      const localDir = await resolveManagedSkillRepoDir(db, skillId);
      const skill = db.getById(skillId);
      if (!skill) {
        throw new SkillRepoPublishError(
          "LOCAL_DIR_MISSING",
          `Skill not found: ${skillId}`,
        );
      }
      const onProgress = createPublishProgressSender(event, requestId);
      return publishSkillToGitRepo(
        { skill, localDir, message: publishRequest?.message },
        {},
        onProgress,
      );
    },
  );
}
