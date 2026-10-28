import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();
const listMock = vi.fn();
const openMock = vi.fn();
const startWatchMock = vi.fn();
const stopWatchMock = vi.fn();
const senderMock = { send: vi.fn() };

vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

vi.mock("../../../src/main/services/external-editors", () => ({
  listInstalledEditors: (...args: unknown[]) => listMock(...args),
  openFileWithEditor: (...args: unknown[]) => openMock(...args),
  startWatchSession: (...args: unknown[]) => startWatchMock(...args),
  stopWatchSession: (...args: unknown[]) => stopWatchMock(...args),
}));

async function setupExternalEditorIpc() {
  vi.resetModules();
  handleMock.mockReset();
  const [{ registerSkillExternalEditorHandlers }, { IPC_CHANNELS }] =
    await Promise.all([
      import("../../../src/main/ipc/skill/external-editor-handlers"),
      import("@agentshub/shared/constants/ipc-channels"),
    ]);
  registerSkillExternalEditorHandlers();
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  for (const call of handleMock.mock.calls) {
    handlers.set(call[0] as string, call[1]);
  }
  return { handlers, IPC_CHANNELS };
}

function invoke(
  handler: ((...args: unknown[]) => unknown) | undefined,
  request: unknown,
) {
  return handler({ sender: senderMock }, request) as Promise<unknown>;
}

beforeEach(() => {
  listMock.mockReset().mockResolvedValue([{ id: "typora", name: "Typora" }]);
  openMock
    .mockReset()
    .mockResolvedValue({ opened: true, watchPath: "/repo/file.md" });
  startWatchMock.mockReset().mockResolvedValue(undefined);
  stopWatchMock.mockReset();
  senderMock.send.mockReset();
});

describe("registerSkillExternalEditorHandlers", () => {
  it("registers all three channels", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    expect(handlers.has(IPC_CHANNELS.SKILL_LIST_EXTERNAL_EDITORS)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR)).toBe(
      true,
    );
    expect(handlers.has(IPC_CHANNELS.SKILL_STOP_EXTERNAL_EDITOR_WATCH)).toBe(
      true,
    );
  });

  it("lists installed editors", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    const result = await invoke(
      handlers.get(IPC_CHANNELS.SKILL_LIST_EXTERNAL_EDITORS),
      undefined,
    );
    expect(result).toEqual([{ id: "typora", name: "Typora" }]);
  });

  it("rejects an open request without filePath", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    await expect(
      invoke(handlers.get(IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR), {}),
    ).rejects.toThrowError(/requires a non-empty filePath/);
  });

  it("rejects a non-string appPath", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    await expect(
      invoke(handlers.get(IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR), {
        appPath: 42,
        filePath: "/repo/file.md",
      }),
    ).rejects.toThrowError(/appPath to be a string/);
  });

  it("opens the file and starts a watch session that forwards change events", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    const result = await invoke(
      handlers.get(IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR),
      { editorId: "typora", filePath: "/repo/file.md" },
    );
    expect(result).toEqual({ opened: true, watchPath: "/repo/file.md" });
    expect(startWatchMock).toHaveBeenCalledTimes(1);
    const [, onChange] = startWatchMock.mock.calls[0];
    onChange("/repo/file.md");
    expect(senderMock.send).toHaveBeenCalledWith(
      IPC_CHANNELS.SKILL_EXTERNAL_EDITOR_FILE_CHANGED,
      { path: "/repo/file.md" },
    );
  });

  it("does not fail the open when watch setup rejects", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    startWatchMock.mockRejectedValue(new Error("watch unavailable"));
    const result = await invoke(
      handlers.get(IPC_CHANNELS.SKILL_OPEN_WITH_EXTERNAL_EDITOR),
      { editorId: "typora", filePath: "/repo/file.md" },
    );
    expect(result).toMatchObject({ opened: true });
  });

  it("stops a watch session and tolerates invalid payloads", async () => {
    const { handlers, IPC_CHANNELS } = await setupExternalEditorIpc();
    await invoke(handlers.get(IPC_CHANNELS.SKILL_STOP_EXTERNAL_EDITOR_WATCH), {
      filePath: 42,
    });
    expect(stopWatchMock).not.toHaveBeenCalled();
    await invoke(
      handlers.get(IPC_CHANNELS.SKILL_STOP_EXTERNAL_EDITOR_WATCH),
      "/repo/file.md",
    );
    expect(stopWatchMock).toHaveBeenCalledWith("/repo/file.md");
  });
});
