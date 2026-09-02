import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { installWindowMocks } from "../../helpers/window";
import type { Skill } from "@agentshub/shared/types";

installWindowMocks();

const aiConfig = {
  provider: "openai",
  apiProtocol: "openai" as const,
  apiKey: "key",
  apiUrl: "https://api.example.com",
  model: "gpt-test",
};

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "skill-1",
    name: overrides.name ?? "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

function resetStore(skills: Skill[] = []) {
  useSkillStore.setState({
    skills,
    analysisProgress: {
      running: false,
      phase: null,
      index: 0,
      total: 0,
      skillNames: [],
    },
    lastAnalysisResult: null,
  });
}

function getSkillApiMock() {
  return (window as unknown as { api: { skill: Record<string, ReturnType<typeof vi.fn>> } })
    .api.skill;
}

function installSkillApiOverrides() {
  const windowApi = (
    window as unknown as {
      api: Record<string, unknown>;
    }
  ).api;
  windowApi.skill = {
    ...(windowApi.skill as Record<string, unknown>),
    onAnalysisCategoriesProgress: vi.fn().mockReturnValue(() => {}),
    analyzeCategories: vi.fn(),
    cancelCategoryAnalysis: vi.fn().mockResolvedValue(false),
    setSkillAnalysis: vi.fn(),
    renameAnalysisCategory: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
  };
  return windowApi.skill as Record<string, ReturnType<typeof vi.fn>>;
}

describe("skill analysis slice", () => {
  beforeEach(() => {
    localStorage.clear();
    resetStore();
    installSkillApiOverrides();
  });

  it("runs a full analysis with progress tracking and reloads skills", async () => {
    const skillApi = getSkillApiMock();
    let progressListener:
      | ((progress: Record<string, unknown>) => void)
      | undefined;
    skillApi.onAnalysisCategoriesProgress.mockImplementation((listener) => {
      progressListener = listener;
      return () => {};
    });
    skillApi.analyzeCategories.mockImplementation(async (options) => {
      progressListener?.({
        phase: "analyzing",
        index: 1,
        total: 2,
        skillNames: ["writer"],
        requestId: options.requestId,
      });
      return {
        analyzedSkillIds: ["skill-1"],
        skippedSkillIds: [],
        failed: [],
        cancelled: false,
      };
    });
    // loadSkills({preferCache:false}) hits getAll; return analyzed skill
    skillApi.getAll.mockResolvedValue([
      makeSkill({ ai_analyzed_at: 5, ai_categories: ["写作"] }),
    ]);

    const result = await useSkillStore
      .getState()
      .startCategoryAnalysis({ aiConfig });

    expect(result).toEqual({
      analyzedSkillIds: ["skill-1"],
      skippedSkillIds: [],
      failed: [],
      cancelled: false,
    });
    expect(skillApi.analyzeCategories).toHaveBeenCalledWith(
      expect.objectContaining({ aiConfig, incremental: false }),
    );
    expect(useSkillStore.getState().lastAnalysisResult).toEqual(result);
    expect(useSkillStore.getState().analysisProgress.running).toBe(false);
    expect(useSkillStore.getState().analysisProgress.phase).toBe("completed");
    expect(useSkillStore.getState().skills).toHaveLength(1);
    expect(skillApi.getAll).toHaveBeenCalledWith();
  });

  it("ignores progress events from other requestIds", async () => {
    const skillApi = getSkillApiMock();
    let progressListener:
      | ((progress: Record<string, unknown>) => void)
      | undefined;
    skillApi.onAnalysisCategoriesProgress.mockImplementation((listener) => {
      progressListener = listener;
      return () => {};
    });
    skillApi.analyzeCategories.mockImplementation(async (options) => {
      progressListener?.({
        phase: "analyzing",
        index: 1,
        total: 1,
        skillNames: ["stale"],
        requestId: "different-request",
      });
      return {
        analyzedSkillIds: [],
        skippedSkillIds: [],
        failed: [],
        cancelled: false,
      };
    });
    skillApi.getAll.mockResolvedValue([]);

    await useSkillStore.getState().startCategoryAnalysis({ aiConfig });

    expect(useSkillStore.getState().analysisProgress.skillNames).toEqual([]);
    expect(useSkillStore.getState().analysisProgress.index).toBe(0);
  });

  it("rejects a second run while one is already running", async () => {
    const skillApi = getSkillApiMock();
    let releaseAnalysis: ((value: unknown) => void) | undefined;
    skillApi.onAnalysisCategoriesProgress.mockReturnValue(() => {});
    skillApi.analyzeCategories.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseAnalysis = resolve;
        }),
    );
    skillApi.getAll.mockResolvedValue([]);

    const first = useSkillStore
      .getState()
      .startCategoryAnalysis({ aiConfig });
    const second = await useSkillStore
      .getState()
      .startCategoryAnalysis({ aiConfig });

    expect(second).toBeNull();
    releaseAnalysis?.({
      analyzedSkillIds: [],
      skippedSkillIds: [],
      failed: [],
      cancelled: false,
    });
    await first;
  });

  it("resets running state when the analysis throws", async () => {
    const skillApi = getSkillApiMock();
    skillApi.onAnalysisCategoriesProgress.mockReturnValue(() => {});
    skillApi.analyzeCategories.mockRejectedValue(
      new Error("AI API Key is not configured"),
    );

    await expect(
      useSkillStore.getState().startCategoryAnalysis({ aiConfig }),
    ).rejects.toThrow("AI API Key is not configured");

    expect(useSkillStore.getState().analysisProgress.running).toBe(false);
    expect(useSkillStore.getState().analysisProgress.phase).toBeNull();
  });

  it("cancels through the API", async () => {
    const skillApi = getSkillApiMock();
    skillApi.cancelCategoryAnalysis.mockResolvedValue(true);
    await expect(
      useSkillStore.getState().cancelCategoryAnalysis(),
    ).resolves.toBe(true);
  });

  it("setSkillAnalysis patches the cached skill in place", async () => {
    resetStore([makeSkill({ id: "skill-1" })]);
    const skillApi = getSkillApiMock();
    skillApi.setSkillAnalysis.mockResolvedValue(
      makeSkill({ id: "skill-1", ai_analyzed_at: 9, ai_categories: ["写作"] }),
    );

    const updated = await useSkillStore
      .getState()
      .setSkillAnalysis("skill-1", { aiCategories: ["写作"] });

    expect(updated?.ai_categories).toEqual(["写作"]);
    expect(useSkillStore.getState().skills[0].ai_categories).toEqual(["写作"]);
  });

  it("renameAnalysisCategory reloads skills when rows changed", async () => {
    resetStore([makeSkill()]);
    const skillApi = getSkillApiMock();
    skillApi.renameAnalysisCategory.mockResolvedValue({ renamed: 2 });
    skillApi.getAll.mockResolvedValue([
      makeSkill({ ai_categories: ["生图"], ai_analyzed_at: 1 }),
    ]);

    const renamed = await useSkillStore
      .getState()
      .renameAnalysisCategory("配图", "生图");

    expect(renamed).toBe(2);
    expect(useSkillStore.getState().skills[0].ai_categories).toEqual(["生图"]);
    expect(skillApi.getAll).toHaveBeenCalledTimes(1);
  });

  it("renameAnalysisCategory skips reload when nothing changed", async () => {
    resetStore([makeSkill()]);
    const skillApi = getSkillApiMock();
    skillApi.renameAnalysisCategory.mockResolvedValue({ renamed: 0 });

    await useSkillStore.getState().renameAnalysisCategory("无", "有");

    expect(skillApi.getAll).not.toHaveBeenCalled();
  });
});
