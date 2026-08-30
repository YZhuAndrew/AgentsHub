import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import DatabaseAdapter from "../../../src/main/database/sqlite";
import { FolderDB } from "../../../src/main/database/folder";
import { PromptDB } from "../../../src/main/database/prompt";
import {
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
} from "../../../src/main/database/schema";
import { registerPromptIPC } from "../../../src/main/ipc/prompt.ipc";
import {
  configureRuntimePaths,
  resetRuntimePaths,
} from "../../../src/main/runtime-paths";

const { handleMock, syncForPromptsMock, syncFromDatabaseMock } = vi.hoisted(
  () => ({
    handleMock: vi.fn(),
    syncForPromptsMock: vi.fn(),
    syncFromDatabaseMock: vi.fn(),
  }),
);

vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

vi.mock("../../../src/main/services/prompt-workspace", () => ({
  syncPromptWorkspaceForPrompts: syncForPromptsMock,
  syncPromptWorkspaceFromDatabase: syncFromDatabaseMock,
}));

/**
 * A prompt row that is already committed must never be reported as a failed
 * create: the field report showed the renderer dropping a saved prompt and
 * inviting duplicates when post-commit workspace sync rejected the IPC call.
 */
describe("prompt IPC create resilience", () => {
  let rawDb: DatabaseAdapter.Database;
  let handlers: Map<string, (...args: unknown[]) => unknown>;

  beforeEach(() => {
    handleMock.mockReset();
    syncForPromptsMock.mockReset();
    syncFromDatabaseMock.mockReset();

    rawDb = new DatabaseAdapter(":memory:");
    rawDb.pragma("foreign_keys = ON");
    rawDb.exec(SCHEMA_TABLES);
    rawDb.exec(SCHEMA_INDEXES);

    registerPromptIPC(new PromptDB(rawDb), new FolderDB(rawDb), rawDb);
    handlers = new Map(
      handleMock.mock.calls.map(([channel, handler]) => [channel, handler]),
    );
  });

  it("returns the created prompt when post-commit workspace sync throws", async () => {
    syncForPromptsMock.mockImplementation(() => {
      throw new Error("EACCES: workspace file not writable");
    });

    const created = await handlers.get(IPC_CHANNELS.PROMPT_CREATE)!(
      {},
      { title: "Resilient", userPrompt: "body" },
    );

    expect((created as { title: string }).title).toBe("Resilient");
    expect(syncForPromptsMock).toHaveBeenCalledTimes(1);
    // registerPromptIPC wraps the module call as (db, folderDb, promptIds).
    expect(
      (syncForPromptsMock.mock.calls[0]?.[2] as string[]).length,
    ).toBe(1);
    const persisted = (await handlers.get(IPC_CHANNELS.PROMPT_GET)!(
      {},
      (created as { id: string }).id,
    )) as { title: string };
    expect(persisted.title).toBe("Resilient");
  });

  it("still rejects when the database insert itself fails", async () => {
    await expect(
      handlers.get(IPC_CHANNELS.PROMPT_CREATE)!(
        {},
        { userPrompt: "missing title" },
      ),
    ).rejects.toThrow();
    expect(syncForPromptsMock).not.toHaveBeenCalled();
  });

  it("returns the updated prompt when post-commit workspace sync throws", async () => {
    const created = (await handlers.get(IPC_CHANNELS.PROMPT_CREATE)!(
      {},
      { title: "Before", userPrompt: "body" },
    )) as { id: string };

    syncForPromptsMock.mockImplementation(() => {
      throw new Error("EACCES: workspace file not writable");
    });

    const updated = await handlers.get(IPC_CHANNELS.PROMPT_UPDATE)!(
      {},
      created.id,
      { title: "After" },
    );

    expect((updated as { title: string }).title).toBe("After");
    const persisted = (await handlers.get(IPC_CHANNELS.PROMPT_GET)!(
      {},
      created.id,
    )) as { title: string };
    expect(persisted.title).toBe("After");
  });

  it("returns success for tag rename when post-commit workspace sync throws", async () => {
    const created = (await handlers.get(IPC_CHANNELS.PROMPT_CREATE)!(
      {},
      { title: "Tagged", userPrompt: "body", tags: ["old"] },
    )) as { id: string };

    syncForPromptsMock.mockImplementation(() => {
      throw new Error("EACCES: workspace file not writable");
    });

    const result = await handlers.get(IPC_CHANNELS.PROMPT_RENAME_TAG)!(
      {},
      "old",
      "new",
    );

    expect(result).toBe(true);
    const persisted = (await handlers.get(IPC_CHANNELS.PROMPT_GET)!(
      {},
      created.id,
    )) as { tags: string[] };
    expect(persisted.tags).toEqual(["new"]);
  });
});
