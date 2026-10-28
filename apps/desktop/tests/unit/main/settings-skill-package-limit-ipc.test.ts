/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import { getCanonicalSkillMaxPackageFileBytes } from "@agentshub/core";
import { DatabaseAdapter, SCHEMA } from "@agentshub/db";

const handlers = new Map<string, (...args: any[]) => any>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: any[]) => any) => {
      handlers.set(channel, handler);
    }),
  },
}));

vi.mock("@agentshub/core", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  coreAIConfigService: {
    read: vi.fn(() => ({
      kind: "prompthub-ai-config",
      version: 1,
      updatedAt: "2026-08-11T00:00:00.000Z",
      providers: [],
      models: [],
      modelRouteDefaults: {},
    })),
    replace: vi.fn(),
  },
}));

vi.mock("../../../src/main/services/network-proxy", () => ({
  applyNetworkProxySettings: vi.fn(async () => undefined),
  detectLocalProxy: vi.fn(async () => null),
}));

const BYTES_PER_MB = 1024 * 1024;

describe("settings IPC skill package limit side effect", () => {
  let database: DatabaseAdapter.Database;

  beforeEach(async () => {
    handlers.clear();
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
    const { registerSettingsIPC } = await import(
      "../../../src/main/ipc/settings.ipc"
    );
    registerSettingsIPC(database);
  });

  afterEach(() => {
    database.close();
    vi.resetModules();
  });

  async function saveSettings(payload: Record<string, unknown>): Promise<void> {
    await handlers.get(IPC_CHANNELS.SETTINGS_SET)?.({}, payload);
  }

  it("re-applies the canonical Skill package limit when the setting is saved", async () => {
    await saveSettings({ skillPackageMaxFileMb: 128 });
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(128 * BYTES_PER_MB);
    const row = database
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get("skillPackageMaxFileMb") as { value: string };
    expect(JSON.parse(row.value)).toBe(128);
  });

  it("leaves the limit untouched when other settings are saved", async () => {
    await saveSettings({ skillPackageMaxFileMb: 200 });
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(200 * BYTES_PER_MB);

    await saveSettings({ theme: "dark" });
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(200 * BYTES_PER_MB);
  });
});
