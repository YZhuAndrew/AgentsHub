import { dialog, ipcMain } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import type {
  SkillExternalEditorFileChangedEvent,
  SkillOpenWithExternalEditorRequest,
} from "@agentshub/shared/types";

import {
  listInstalledEditors,
  openFileWithEditor,
  startWatchSession,
  stopWatchSession,
} from "../../services/external-editors";

function requireValidRequest(
  request: unknown,
  channel: string,
): SkillOpenWithExternalEditorRequest {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new Error(`${channel} requires a request object`);
  }
  const { editorId, appPath, filePath } = request as Record<string, unknown>;
  if (typeof filePath !== "string" || filePath.trim() === "") {
    throw new Error(`${channel} requires a non-empty filePath field`);
  }
  if (editorId !== undefined && typeof editorId !== "string") {
    throw new Error(`${channel} requires editorId to be a string`);
  }
  if (appPath !== undefined && typeof appPath !== "string") {
    throw new Error(`${channel} requires appPath to be a string`);
  }
  return {
    ...(typeof editorId === "string" && editorId.trim()
      ? { editorId }
      : {}),
    ...(typeof appPath === "string" && appPath.trim() ? { appPath } : {}),
    filePath,
  } as SkillOpenWithExternalEditorRequest;
}

/** Register the external-editor open + watch handlers. */
export function registerSkillExternalEditorHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.SKILL_LIST_EXTERNAL_EDITORS, async () =>
    listInstalledEditors(),
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR,
    async (event, request: unknown) => {
      const channel = IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR;
      const validRequest = requireValidRequest(request, channel);
      const result = await openFileWithEditor(validRequest);
      const sender = event?.sender;
      // The watch session starts only after a successful launch; change
      // events go straight to the requesting renderer and die with it.
      void startWatchSession(result.watchPath, (changedPath) => {
        if (!sender) return;
        const payload: SkillExternalEditorFileChangedEvent = {
          path: changedPath,
        };
        try {
          sender.send(IPC_CHANNELS.SKILL_EXTERNAL_EDITOR_FILE_CHANGED, payload);
        } catch {
          // Renderer may be gone; the session cleans up via stop/lifetime.
        }
      }).catch(() => {
        // Watch setup must never fail the already-successful open.
      });
      return result;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_STOP_EXTERNAL_EDITOR_WATCH,
    (_event, filePath: unknown) => {
      if (typeof filePath === "string" && filePath.trim()) {
        stopWatchSession(filePath);
      }
      return { stopped: true };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SELECT_EXTERNAL_EDITOR_APP,
    async () => {
      const options: Electron.OpenDialogOptions =
        process.platform === "darwin"
          ? {
              properties: ["openFile", "openDirectory"],
              filters: [{ name: "Applications", extensions: ["app"] }],
            }
          : {
              properties: ["openFile"],
            };
      const result = await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0];
    },
  );
}
