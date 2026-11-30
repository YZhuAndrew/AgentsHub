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
