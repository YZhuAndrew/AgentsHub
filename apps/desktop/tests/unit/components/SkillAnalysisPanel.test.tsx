import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { SkillAnalysisPanel } from "../../../src/renderer/components/skill/SkillAnalysisPanel";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import type { Skill } from "@agentshub/shared/types";

installWindowMocks();

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: "skill-1",
    name: "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

const aiModels = [
  {
    id: "model-1",
    provider: "openai",
    apiProtocol: "openai",
    apiKey: "key",
    apiUrl: "https://api.example.com",
    model: "gpt-test",
    isDefault: true,
    type: "chat",
  },
] as never[];

function getSkillApiMock() {
  const api = (window as unknown as { api: Record<string, unknown> }).api;
  api.skill = {
    ...(api.skill as Record<string, unknown>),
    onAnalysisCategoriesProgress: vi.fn().mockReturnValue(() => {}),
    analyzeCategories: vi.fn().mockResolvedValue({
      analyzedSkillIds: ["skill-1"],
      skippedSkillIds: [],
      failed: [],
      cancelled: false,
    }),
    setSkillAnalysis: vi.fn().mockImplementation(async (skillId, params) =>
      makeSkill({
        id: skillId,
        ai_categories: params.aiCategories,
        ai_analysis_summary: params.aiSummary ?? undefined,
        ai_analyzed_at: 1,
      }),
    ),
    getAll: vi.fn().mockResolvedValue([]),
  };
  return api.skill as Record<string, ReturnType<typeof vi.fn>>;
}

function setupPanel(skill: Skill, options?: { aiModels?: never[] | null }) {
  useSkillStore.setState({
    skills: [skill],
    analysisProgress: {
      running: false,
      phase: null,
      index: 0,
      total: 0,
      skillNames: [],
    },
    lastAnalysisResult: null,
  });
  useSettingsStore.setState({
    aiModels: options?.aiModels === null ? [] : (options?.aiModels ?? aiModels),
    modelRouteDefaults: {},
  } as never);
  return renderWithI18n(<SkillAnalysisPanel skill={skill} />, { language: "zh" });
}

describe("SkillAnalysisPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    getSkillApiMock();
  });

  it("shows the analysis result: categories, summary, and last analyzed time", async () => {
    const { container } = await setupPanel(
      makeSkill({
        ai_analyzed_at: new Date("2026-09-01T10:00:00").getTime(),
        ai_categories: ["写作", "排版"],
        ai_analysis_summary: "用于中文写作的技能",
      }),
    );

    expect(screen.getByText("写作")).toBeInTheDocument();
    expect(screen.getByText("排版")).toBeInTheDocument();
    expect(container.textContent).toContain("用于中文写作的技能");
    expect(container.textContent).toContain("上次分析");
  });

  it("shows the unanalyzed state when no analysis exists", async () => {
    const { container } = await setupPanel(makeSkill());
    expect(container.textContent).toContain("暂无类别");
    expect(container.textContent).toContain("尚未分析过");
  });

  it("re-analyzes only this skill through the run options", async () => {
    const skillApi = getSkillApiMock();
    await setupPanel(
      makeSkill({ ai_analyzed_at: 1, ai_categories: ["写作"] }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /重新分析此技能/ }),
    );

    await waitFor(() => {
      expect(skillApi.analyzeCategories).toHaveBeenCalledTimes(1);
    });
    const options = skillApi.analyzeCategories.mock.calls[0][0];
    expect(options.skillIds).toEqual(["skill-1"]);
    expect(options.aiConfig).toMatchObject({ model: "gpt-test" });
    expect(typeof options.requestId).toBe("string");
  });

  it("saves an edited summary through setSkillAnalysis", async () => {
    const skillApi = getSkillApiMock();
    await setupPanel(
      makeSkill({ ai_analyzed_at: 1, ai_categories: ["写作"] }),
    );

    fireEvent.click(screen.getByRole("button", { name: "编辑摘要" }));
    const textarea = screen.getByLabelText("用途摘要");
    fireEvent.change(textarea, { target: { value: "新的摘要" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("skill-1", {
        aiCategories: ["写作"],
        aiSummary: "新的摘要",
      });
    });
  });

  it("edits categories through the shared modal", async () => {
    const skillApi = getSkillApiMock();
    await setupPanel(
      makeSkill({ ai_analyzed_at: 1, ai_categories: ["写作"] }),
    );

    fireEvent.click(screen.getByRole("button", { name: "编辑类别" }));
    const input = await screen.findByPlaceholderText(/输入类别名/);
    fireEvent.change(input, { target: { value: "排版" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("skill-1", {
        aiCategories: ["写作", "排版"],
      });
    });
  });

  it("disables re-analysis without an AI config", async () => {
    await setupPanel(makeSkill(), { aiModels: null });
    const button = screen.getByRole("button", { name: /重新分析此技能/ });
    expect(button).toBeDisabled();
  });
});
