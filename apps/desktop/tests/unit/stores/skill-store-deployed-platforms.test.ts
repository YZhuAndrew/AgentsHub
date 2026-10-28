import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";

describe("skill store deployed platform details", () => {
  beforeEach(() => {
    useSkillStore.setState({
      skills: [
        createSkillFixture({ id: "skill-1", name: "alpha" }),
        createSkillFixture({ id: "skill-2", name: "beta" }),
      ],
      deployedSkillNames: new Set<string>(),
      deployedPlatformsBySkillId: {},
    });
    useSettingsStore.setState({ aiModels: [] });
  });

  it("stores per-platform install details alongside the deployed set", async () => {
    const batch = vi.fn().mockResolvedValue({
      "skill-1": { claude: true, codex: false },
      "skill-2": { claude: true },
    });
    installWindowMocks({
      api: { skill: { getMdInstallStatusBatch: batch } },
    });

    await useSkillStore.getState().loadDeployedStatus({ force: true });

    const state = useSkillStore.getState();
    expect(state.deployedPlatformsBySkillId).toEqual({
      "skill-1": { claude: true, codex: false },
      "skill-2": { claude: true },
    });
    expect([...state.deployedSkillNames].sort()).toEqual(["skill-1", "skill-2"]);
    expect(batch).toHaveBeenCalledWith(["skill-1", "skill-2"]);
  });

  it("does not call the batch endpoint when the library is empty", async () => {
    const batch = vi.fn().mockResolvedValue({});
    installWindowMocks({
      api: { skill: { getMdInstallStatusBatch: batch } },
    });
    useSkillStore.setState({ skills: [] });

    await useSkillStore.getState().loadDeployedStatus({ force: true });

    expect(batch).not.toHaveBeenCalled();
    expect(useSkillStore.getState().deployedPlatformsBySkillId).toEqual({});
  });

  it("resets the details map when the batch refresh fails", async () => {
    useSkillStore.setState({
      deployedPlatformsBySkillId: { "skill-1": { claude: true } },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      installWindowMocks({
        api: {
          skill: {
            getMdInstallStatusBatch: vi
              .fn()
              .mockRejectedValue(new Error("boom")),
          },
        },
      });

      await useSkillStore.getState().loadDeployedStatus({ force: true });

      const state = useSkillStore.getState();
      expect(state.deployedPlatformsBySkillId).toEqual({});
      expect(state.deployedSkillNames.size).toBe(0);
    } finally {
      warn.mockRestore();
    }
  });
});
