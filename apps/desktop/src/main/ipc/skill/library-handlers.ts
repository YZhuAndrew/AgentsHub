import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import { ipcMain } from "electron";

import type { Database } from "@agentshub/db";

import {
  addSkillLibraryRoot,
  readSkillLibraryRoots,
  removeSkillLibraryRoot,
  rescanSkillLibrary,
  setDefaultSkillLibraryRoot,
  buildSkillLibraryValidationContext,
  type SkillLibraryValidationContextProvider,
} from "../../services/skill-library-settings";
import {
  readSkillGitState,
  runSkillGitFetch,
  runSkillGitFastForward,
} from "../../services/skill-git-service";

export interface SkillLibraryIPCContext {
  db: Database.Database;
  /** Injectable validation context for tests; defaults to the full build. */
  validationContextProvider?: SkillLibraryValidationContextProvider;
}

function failurePayload(error: unknown): {
  ok: false;
  errorCode: string;
  detail: string;
} {
  return {
    ok: false,
    errorCode: "internal-error",
    detail: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Register Skill library IPC handlers. Handlers validate input types and
 * return discriminated results instead of throwing for domain failures.
 */
export function registerSkillLibraryHandlers(context: SkillLibraryIPCContext): void {
  const { db } = context;
  const validationContextProvider =
    context.validationContextProvider ?? (() => buildSkillLibraryValidationContext(db));

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_GET_ROOTS, () => {
    try {
      return { ok: true, roots: readSkillLibraryRoots(db) };
    } catch (error) {
      console.error("skillLibrary:getRoots failed:", error);
      return failurePayload(error);
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_ADD_ROOT, (_event, candidatePath) => {
    try {
      return addSkillLibraryRoot(
        db,
        candidatePath,
        validationContextProvider(),
      );
    } catch (error) {
      console.error("skillLibrary:addRoot failed:", error);
      return failurePayload(error);
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_REMOVE_ROOT, (_event, rootId) => {
    try {
      return removeSkillLibraryRoot(db, rootId);
    } catch (error) {
      console.error("skillLibrary:removeRoot failed:", error);
      return failurePayload(error);
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILL_LIBRARY_SET_DEFAULT_ROOT,
    (_event, rootId) => {
      try {
        return setDefaultSkillLibraryRoot(db, rootId);
      } catch (error) {
        console.error("skillLibrary:setDefaultRoot failed:", error);
        return failurePayload(error);
      }
    },
  );

  // Focus-driven rescans coalesce: concurrent invocations await one run,
  // and a completed run within 5s is reused instead of rescanning again.
  // 聚焦驱动的重扫合并：并发调用等待同一次执行；5 秒内已完成的直接复用。
  let inFlight: Promise<unknown> | null = null;
  let lastCompletedAt = 0;
  let lastOutcome: unknown = null;
  ipcMain.handle(IPC_CHANNELS.SKILL_GIT_STATE, (_event, skillId) => {
    try {
      return readSkillGitState(db, String(skillId));
    } catch (error) {
      console.error("skillGit:state failed:", error);
      return null;
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_GIT_FETCH, async (_event, skillId) => {
    try {
      return await runSkillGitFetch(db, String(skillId));
    } catch (error) {
      console.error("skillGit:fetch failed:", error);
      return null;
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_GIT_FF_UPDATE, async (_event, skillId) => {
    try {
      return await runSkillGitFastForward(db, String(skillId));
    } catch (error) {
      console.error("skillGit:ffUpdate failed:", error);
      return null;
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_FOCUS_REFRESH, async () => {
    try {
      if (inFlight) {
        await inFlight;
        return lastOutcome;
      }
      if (Date.now() - lastCompletedAt < 5_000 && lastOutcome !== null) {
        return lastOutcome;
      }
      const run = (async () => {
        const outcome = {
          ok: true,
          roots: readSkillLibraryRoots(db),
          summary: rescanSkillLibrary(db),
        };
        lastCompletedAt = Date.now();
        lastOutcome = outcome;
        return outcome;
      })();
      inFlight = run;
      try {
        return await run;
      } finally {
        inFlight = null;
      }
    } catch (error) {
      console.error("skillLibrary:focusRefresh failed:", error);
      return failurePayload(error);
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_RESCAN, () => {
    try {
      return {
        ok: true,
        roots: readSkillLibraryRoots(db),
        summary: rescanSkillLibrary(db),
      };
    } catch (error) {
      console.error("skillLibrary:rescan failed:", error);
      return failurePayload(error);
    }
  });
}
