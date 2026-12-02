import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import { ipcMain } from "electron";

import { recloneSkillIntoLibrary } from "@agentshub/core";

import { SkillLibraryDB, type Database } from "@agentshub/db";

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
import {
  getSkillLibraryMigrationStatus,
  migrateToSkillLibrary,
  type SkillLibraryMigrationDeps,
} from "../../services/skill-library-migration-service";
import {
  moveSkillLibraryEntry,
  previewSkillLibraryMove,
} from "../../services/skill-library-move-service";
import {
  createDatabaseSafetyPoint,
} from "@agentshub/db";
import {
  createUpgradeDataSnapshot,
} from "../../services/upgrade-backup";
import {
  reconcileManagedSkillSymlinks,
} from "../../services/skill-platform-symlink-reconciliation";
import {
  linkSkillLibraryRemote,
  linkSkillLibraryRemotesBatch,
} from "../../services/skill-git-link-service";
import type {
  SkillLibraryLinkRemoteRequest,
} from "@agentshub/shared/types";

export interface SkillLibraryIPCContext {
  db: Database.Database;
  /** Injectable validation context for tests; defaults to the full build. */
  validationContextProvider?: SkillLibraryValidationContextProvider;
  /** Injectable migration deps for tests; defaults to the full build. */
  migrationDeps?: SkillLibraryMigrationDeps;
  /** Injectable move deps for tests; defaults to the full build. */
  moveDeps?: Record<string, never> | import("@agentshub/core").SkillLibraryMoveDeps;
}

function createDefaultMigrationDeps(): SkillLibraryMigrationDeps {
  return {
    createDatabaseSafetyPoint,
    createUpgradeDataSnapshot,
    reconcileSymlinks: (options) =>
      reconcileManagedSkillSymlinks(options),
  };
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

  // Link remote handlers validate the request shape before touching git and
  // return per-item results instead of throwing for domain failures.
  // 关联远端 handler 先校验请求形状再触碰 git，领域失败返回逐项结果而非抛错。
  const isValidLinkRequest = (
    request: unknown,
  ): request is SkillLibraryLinkRemoteRequest => {
    if (!request || typeof request !== "object" || Array.isArray(request)) {
      return false;
    }
    const candidate = request as Partial<SkillLibraryLinkRemoteRequest>;
    return (
      typeof candidate.skillId === "string" &&
      candidate.skillId.trim() !== "" &&
      typeof candidate.url === "string" &&
      (candidate.branch === undefined || typeof candidate.branch === "string")
    );
  };

  ipcMain.handle(
    IPC_CHANNELS.SKILL_GIT_LINK_REMOTE,
    async (_event, request: unknown) => {
      try {
        if (!isValidLinkRequest(request)) {
          return {
            ok: false,
            errorCode: "invalid-request",
            detail: "linkRemote requires { skillId, url, branch? }",
          };
        }
        return await linkSkillLibraryRemote(db, request.skillId, {
          url: request.url,
          ...(request.branch !== undefined ? { branch: request.branch } : {}),
        });
      } catch (error) {
        console.error("skillGit:linkRemote failed:", error);
        return failurePayload(error);
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_GIT_LINK_REMOTE_BATCH,
    async (_event, requests: unknown) => {
      try {
        if (!Array.isArray(requests) || !requests.every(isValidLinkRequest)) {
          return {
            ok: false,
            errorCode: "invalid-request",
            detail: "linkRemoteBatch requires an array of { skillId, url, branch? }",
          };
        }
        return {
          ok: true,
          results: await linkSkillLibraryRemotesBatch(db, requests),
        };
      } catch (error) {
        console.error("skillGit:linkRemoteBatch failed:", error);
        return failurePayload(error);
      }
    },
  );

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

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_MIGRATION_STATUS, () => {
    try {
      return { ok: true, status: getSkillLibraryMigrationStatus(db) };
    } catch (error) {
      console.error("skillLibrary:migrationStatus failed:", error);
      return failurePayload(error);
    }
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_LIBRARY_MIGRATE, async (_event, request) => {
    try {
      const targetRootId =
        request && typeof request === "object"
          ? (request as { targetRootId?: unknown }).targetRootId
          : undefined;
      if (typeof targetRootId !== "string" || targetRootId.trim() === "") {
        return {
          ok: false,
          errorCode: "invalid-request",
          detail: "skillLibrary:migrate requires a targetRootId",
        };
      }
      const result = await migrateToSkillLibrary(
        db,
        targetRootId,
        context.migrationDeps ?? createDefaultMigrationDeps(),
      );
      return { ok: true, result };
    } catch (error) {
      console.error("skillLibrary:migrate failed:", error);
      return failurePayload(error);
    }
  });

  const isValidMoveRequest = (
    request: unknown,
  ): request is { skillId: string; targetRootId: string } => {
    if (!request || typeof request !== "object") return false;
    const candidate = request as { skillId?: unknown; targetRootId?: unknown };
    return (
      typeof candidate.skillId === "string" &&
      candidate.skillId.trim() !== "" &&
      typeof candidate.targetRootId === "string" &&
      candidate.targetRootId.trim() !== ""
    );
  };

  ipcMain.handle(
    IPC_CHANNELS.SKILL_LIBRARY_PREVIEW_MOVE,
    async (_event, request: unknown) => {
      try {
        if (!isValidMoveRequest(request)) {
          return {
            ok: false,
            errorCode: "invalid-request",
            detail: "previewMove requires { skillId, targetRootId }",
          };
        }
        return {
          ok: true,
          preview: await previewSkillLibraryMove(db, request),
        };
      } catch (error) {
        console.error("skillLibrary:previewMove failed:", error);
        return failurePayload(error);
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_LIBRARY_MOVE,
    async (_event, request: unknown) => {
      try {
        if (!isValidMoveRequest(request)) {
          return {
            ok: false,
            errorCode: "invalid-request",
            detail: "move requires { skillId, targetRootId }",
          };
        }
        const result = await moveSkillLibraryEntry(
          db,
          request,
          context.moveDeps ?? {},
        );
        // Domain refusals (conflict/failed lanes) surface as structured
        // error codes so the renderer can explain them per kind.
        // 领域拒绝（冲突/失败通道）转为结构化错误码，按种类提示。
        if (result.status !== "moved") {
          return {
            ok: false,
            errorCode: result.status,
            detail: `skill move ended with ${result.status}`,
          };
        }
        return { ok: true, result };
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          typeof (error as { code?: unknown }).code === "string"
        ) {
          return {
            ok: false,
            errorCode: (error as { code: string }).code,
            detail: error.message,
          };
        }
        console.error("skillLibrary:move failed:", error);
        return failurePayload(error);
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_LIBRARY_RECLONE,
    async (_event, request: unknown) => {
      try {
        const candidate = request as {
          skillId?: unknown;
          targetRootId?: unknown;
        };
        if (
          !request ||
          typeof request !== "object" ||
          typeof candidate.skillId !== "string" ||
          candidate.skillId.trim() === "" ||
          (candidate.targetRootId !== undefined &&
            typeof candidate.targetRootId !== "string")
        ) {
          return {
            ok: false,
            errorCode: "invalid-request",
            detail: "reclone requires { skillId, targetRootId? }",
          };
        }
        const targetRootId =
          typeof candidate.targetRootId === "string"
            ? candidate.targetRootId
            : undefined;
        const result = await recloneSkillIntoLibrary(
          { db, libraryDb: new SkillLibraryDB(db) },
          { skillId: candidate.skillId, rootId: targetRootId },
        );
        if (
          result.status === "refused" ||
          result.status === "clone-failed" ||
          result.status === "target-conflict"
        ) {
          return {
            ok: false,
            errorCode: result.errorCode ?? result.status,
            detail: result.detail ?? `reclone ended with ${result.status}`,
          };
        }
        return { ok: true, result };
      } catch (error) {
        console.error("skillLibrary:reclone failed:", error);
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
