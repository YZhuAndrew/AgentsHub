import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../../../src/renderer/i18n", () => ({
  __esModule: true,
  default: { language: "en" },
  changeLanguage: vi.fn(),
}));

async function importStoreWithSpy() {
  vi.resetModules();
  localStorage.clear();
  const setSpy = vi.fn().mockResolvedValue(undefined);
  window.api = {
    ...(window.api ?? {}),
    settings: {
      ...(window.api?.settings ?? {}),
      set: setSpy,
    },
  };
  const mod = await import("../../../src/renderer/stores/settings.store");
  await Promise.resolve();
  return { useSettingsStore: mod.useSettingsStore, setSpy };
}

function lastSkillPackagePayload(spy: ReturnType<typeof vi.fn>) {
  for (let i = spy.mock.calls.length - 1; i >= 0; i -= 1) {
    const payload = spy.mock.calls[i]?.[0] as
      | { skillPackageMaxFileMb?: unknown }
      | undefined;
    if (payload && "skillPackageMaxFileMb" in payload) {
      return payload.skillPackageMaxFileMb;
    }
  }
  return undefined;
}

describe("settings skill package size limit", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("defaults to 64 MB", async () => {
    const { useSettingsStore } = await importStoreWithSpy();
    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(64);
  });

  it("clamps out-of-range values and syncs the clamped value to main", async () => {
    const { useSettingsStore, setSpy } = await importStoreWithSpy();

    useSettingsStore.getState().setSkillPackageMaxFileMb(0);
    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(1);
    expect(lastSkillPackagePayload(setSpy)).toBe(1);

    useSettingsStore.getState().setSkillPackageMaxFileMb(99999);
    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(1024);
    expect(lastSkillPackagePayload(setSpy)).toBe(1024);

    useSettingsStore.getState().setSkillPackageMaxFileMb(64.6);
    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(65);
    expect(lastSkillPackagePayload(setSpy)).toBe(65);
  });

  it("falls back to the default for non-numeric input", async () => {
    const { useSettingsStore, setSpy } = await importStoreWithSpy();

    useSettingsStore
      .getState()
      .setSkillPackageMaxFileMb(Number.NaN as unknown as number);
    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(64);
    expect(lastSkillPackagePayload(setSpy)).toBe(64);
  });
});
