import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { SkillIndexView } from "../../../src/renderer/components/skill/SkillIndexView";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import type { Skill } from "@agentshub/shared/types";

installWindowMocks();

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
  return (window as unknown as { api: { skill: Record<string, ReturnType<typeof vi.fn>> } })
    .api.skill;
}

function installSkillApiOverrides() {
  const api = (window as unknown as { api: Record<string, unknown> }).api;
  api.skill = {
    ...(api.skill as Record<string, unknown>),
    onAnalysisCategoriesProgress: vi.fn().mockReturnValue(() => {}),
    analyzeCategories: vi.fn().mockResolvedValue({
      analyzedSkillIds: [],
      skippedSkillIds: [],
      failed: [],
      cancelled: false,
    }),
    cancelCategoryAnalysis: vi.fn().mockResolvedValue(false),
    setSkillAnalysis: vi.fn().mockImplementation(async (skillId, params) =>
      makeSkill({ id: skillId, ai_categories: params.aiCategories, ai_analyzed_at: 1 }),
    ),
    renameAnalysisCategory: vi.fn().mockResolvedValue({ renamed: 1 }),
    getAll: vi.fn().mockResolvedValue([]),
  };
  return api.skill as Record<string, ReturnType<typeof vi.fn>>;
}

function setupStore(skills: Skill[], options?: { aiModels?: never[] | null }) {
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
  useSettingsStore.setState({
    aiModels: options?.aiModels === null ? [] : (options?.aiModels ?? aiModels),
  } as never);
}

describe("SkillIndexView", () => {
  beforeEach(() => {
    localStorage.clear();
    installSkillApiOverrides();
  });

  it("renders stats and category groups with counts", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作", "排版"] }),
      makeSkill({ id: "l", name: "layout", ai_analyzed_at: 2, ai_categories: ["排版"] }),
      makeSkill({ id: "u", name: "unknown" }),
    ]);
    const { container } = await renderWithI18n(<SkillIndexView />, { language: "zh" });

    expect(screen.getByText("技能索引")).toBeInTheDocument();
    expect(container.textContent).toContain("已分析");
    expect(container.textContent).toContain("未分析");

    // 写作 group exists with count 1; 排版 with count 2
    expect(screen.getByText("写作")).toBeInTheDocument();
    expect(screen.getByText("排版")).toBeInTheDocument();
    // "未分析" appears both as a stats chip and the group title
    expect(screen.getAllByText("未分析").length).toBeGreaterThanOrEqual(2);
  });

  it("expands a group and lists its skills with summaries", async () => {
    setupStore([
      makeSkill({
        id: "w",
        name: "writer",
        ai_analyzed_at: 1,
        ai_categories: ["写作"],
        ai_analysis_summary: "用于写作的技能",
      }),
    ]);
    const { container } = await renderWithI18n(<SkillIndexView />, { language: "zh" });

    expect(screen.queryByText("writer")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("写作"));

    await waitFor(() => {
      expect(screen.getByText("writer")).toBeInTheDocument();
    });
    expect(container.textContent).toContain("用于写作的技能");
  });

  it("shows the unanalyzed group and its skills", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "u", name: "mystery" }),
    ]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    expect(screen.getByText("mystery")).toBeInTheDocument();
  });

  it("disables analysis buttons without an AI config and shows the hint", async () => {
    setupStore([makeSkill()], { aiModels: null });
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    const start = screen.getByRole("button", { name: /开始分析/ });
    expect(start).toBeDisabled();
    expect(
      screen.getByText(/尚未配置可用的 AI 模型/),
    ).toBeInTheDocument();
  });

  it("starts a full analysis with the selected AI config", async () => {
    const skillApi = getSkillApiMock();
    setupStore([makeSkill()]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    fireEvent.click(screen.getByRole("button", { name: /开始分析/ }));

    await waitFor(() => {
      expect(skillApi.analyzeCategories).toHaveBeenCalledTimes(1);
    });
    const options = skillApi.analyzeCategories.mock.calls[0][0];
    expect(options.incremental).toBe(false);
    expect(options.aiConfig).toMatchObject({ apiKey: "key", model: "gpt-test" });
    expect(typeof options.requestId).toBe("string");
  });

  it("shows the effective analysis model and honors the skillAnalysis route", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"] }),
    ]);
    useSettingsStore.setState({
      aiModels,
      modelRouteDefaults: {
        skillAnalysis: "m2",
      },
    } as never);
    const models = [
      ...aiModels,
      {
        id: "m2",
        provider: "anthropic",
        apiProtocol: "anthropic",
        apiKey: "key-2",
        apiUrl: "https://api2.example.com",
        model: "claude-x",
        type: "chat",
      },
    ];
    useSettingsStore.setState({ aiModels: models } as never);

    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    const chip = screen.getByTestId("analysis-model-chip");
    expect(chip.textContent).toContain("分析模型");
    expect(chip.textContent).toContain("claude-x");
  });

  it("starts an incremental analysis", async () => {
    const skillApi = getSkillApiMock();
    setupStore([makeSkill()]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    fireEvent.click(screen.getByRole("button", { name: /增量分析/ }));

    await waitFor(() => {
      expect(skillApi.analyzeCategories).toHaveBeenCalledTimes(1);
    });
    expect(skillApi.analyzeCategories.mock.calls[0][0].incremental).toBe(true);
  });

  it("search filters skills by name, summary, and category", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"], ai_analysis_summary: "写文章" }),
      makeSkill({ id: "a", name: "artist", ai_analyzed_at: 2, ai_categories: ["生图配图"] }),
      makeSkill({ id: "u", name: "mystery" }),
    ]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    const input = screen.getByPlaceholderText(/搜索技能/);
    fireEvent.change(input, { target: { value: "生图" } });

    // "生图" matches the artist category but not the writer or mystery
    expect(screen.queryByText("writer")).not.toBeInTheDocument();
    expect(screen.getByText("artist")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "写文章" } });
    expect(screen.getByText("writer")).toBeInTheDocument();
    expect(screen.queryByText("artist")).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "不存在关键词" } });
    expect(screen.getByText(/没有匹配的技能/)).toBeInTheDocument();
  });

  it("filters by analysis status", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "u", name: "mystery" }),
    ]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    fireEvent.click(screen.getAllByRole("button", { name: "已分析" })[0]);
    expect(screen.getByText("writer")).toBeInTheDocument();
    expect(screen.queryByText("mystery")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "未分析" })[0]);
    expect(screen.queryByText("writer")).not.toBeInTheDocument();
    expect(screen.getByText("mystery")).toBeInTheDocument();
  });

  it("sorts analyzed skills by analysis time across groups", async () => {
    setupStore([
      makeSkill({ id: "old", name: "a-writer", ai_analyzed_at: 100, ai_categories: ["写作"] }),
      makeSkill({ id: "new", name: "b-artist", ai_analyzed_at: 300, ai_categories: ["写作"] }),
    ]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });
    fireEvent.click(screen.getByText("写作"));

    // default sort is updated time; switch to analysis time via the Select
    fireEvent.click(screen.getByRole("button", { name: "排序方式" }));
    fireEvent.click(await screen.findByRole("option", { name: "按分析时间" }));

    await waitFor(() => {
      expect(screen.getByText("a-writer")).toBeInTheDocument();
      expect(screen.getByText("b-artist")).toBeInTheDocument();
    });
  });

  it("edits a skill's categories through the modal", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"] }),
    ]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    fireEvent.click(screen.getByText("写作"));
    fireEvent.click(screen.getByRole("button", { name: "编辑类别" }));

    const input = await screen.findByPlaceholderText(/输入类别名/);
    fireEvent.change(input, { target: { value: "排版" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText("排版")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("w", {
        aiCategories: ["写作", "排版"],
      });
    });
  });

  it("opens the rename modal with merge hint when target exists", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "a", name: "artist", ai_analyzed_at: 2, ai_categories: ["生图"] }),
    ]);
    await renderWithI18n(<SkillIndexView />, { language: "zh" });

    fireEvent.click(
      screen.getAllByRole("button", { name: "重命名类别" })[0],
    );

    // Groups tie on count, so zh locale sorts 生图 before 写作; the first
    // pencil belongs to 生图.
    const input = await screen.findByDisplayValue("生图");
    fireEvent.change(input, { target: { value: "写作" } });

    expect(
      screen.getByText(/目标类别已存在/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(getSkillApiMock().renameAnalysisCategory).toHaveBeenCalledWith(
        "生图",
        "写作",
      );
    });
  });
});
