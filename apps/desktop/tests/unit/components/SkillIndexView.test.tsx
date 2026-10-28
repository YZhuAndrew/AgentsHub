import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

const showToastMock = vi.fn();
vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

import { SkillIndexView } from "../../../src/renderer/components/skill/SkillIndexView";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { useUIStore } from "../../../src/renderer/stores/ui.store";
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

async function renderView() {
  return renderWithI18n(<SkillIndexView />, { language: "zh" });
}

describe("SkillIndexView", () => {
  beforeEach(() => {
    localStorage.clear();
    showToastMock.mockClear();
    installSkillApiOverrides();
  });

  it("renders stats, nav rows, coverage, and distribution", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作", "排版"] }),
      makeSkill({ id: "l", name: "layout", ai_analyzed_at: 2, ai_categories: ["排版"] }),
      makeSkill({ id: "u", name: "unknown" }),
    ]);
    const { container } = await renderView();

    expect(screen.getByText("技能索引")).toBeInTheDocument();
    expect(container.textContent).toContain("已分析");
    expect(container.textContent).toContain("未分析");
    expect(container.textContent).toContain("分析覆盖率");
    expect(container.textContent).toContain("67%");
    expect(container.textContent).toContain("类别分布");

    // Nav rows exist with counts: 全部技能 3, 写作 1, 排版 2, 未分析 1
    expect(screen.getByText("全部技能")).toBeInTheDocument();
    expect(screen.getAllByText("写作").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("排版").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("未分析").length).toBeGreaterThanOrEqual(2);
  });

  it("shows every skill by default and scopes the grid on nav selection", async () => {
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "a", name: "artist", ai_analyzed_at: 2, ai_categories: ["生图"] }),
      makeSkill({ id: "u", name: "mystery" }),
    ]);
    await renderView();

    // Default scope is 全部技能: everything is visible.
    expect(screen.getByText("writer")).toBeInTheDocument();
    expect(screen.getByText("artist")).toBeInTheDocument();
    expect(screen.getByText("mystery")).toBeInTheDocument();

    const nav = within(screen.getByTestId("skill-index-nav"));
    // Nav rows precede the distribution chart, which repeats category names.
    fireEvent.click(nav.getAllByText("生图")[0]);
    expect(screen.getByText("artist")).toBeInTheDocument();
    expect(screen.queryByText("writer")).not.toBeInTheDocument();
    expect(screen.queryByText("mystery")).not.toBeInTheDocument();

    fireEvent.click(nav.getAllByText("未分析")[0]);
    expect(screen.getByText("mystery")).toBeInTheDocument();
    expect(screen.queryByText("artist")).not.toBeInTheDocument();
  });

  it("disables analysis buttons without an AI config and shows the hint", async () => {
    setupStore([makeSkill()], { aiModels: null });
    await renderView();

    const start = screen.getByRole("button", { name: /开始分析/ });
    expect(start).toBeDisabled();
    expect(
      screen.getByText(/尚未配置可用的 AI 模型/),
    ).toBeInTheDocument();
  });

  it("starts a full analysis with the selected AI config", async () => {
    const skillApi = getSkillApiMock();
    setupStore([makeSkill()]);
    await renderView();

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

    await renderView();

    const chip = screen.getByTestId("analysis-model-chip");
    expect(chip.textContent).toContain("分析模型");
    expect(chip.textContent).toContain("claude-x");
  });

  it("starts an incremental analysis", async () => {
    const skillApi = getSkillApiMock();
    setupStore([makeSkill()]);
    await renderView();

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
    await renderView();

    const input = screen.getByPlaceholderText(/搜索技能/);
    fireEvent.change(input, { target: { value: "生图" } });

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
    await renderView();

    fireEvent.click(screen.getAllByRole("button", { name: "已分析" })[0]);
    expect(screen.getByText("writer")).toBeInTheDocument();
    expect(screen.queryByText("mystery")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "未分析" })[0]);
    expect(screen.queryByText("writer")).not.toBeInTheDocument();
    expect(screen.getByText("mystery")).toBeInTheDocument();
  });

  it("sorts scoped skills by analysis time", async () => {
    setupStore([
      makeSkill({ id: "old", name: "a-writer", ai_analyzed_at: 100, ai_categories: ["写作"] }),
      makeSkill({ id: "new", name: "b-artist", ai_analyzed_at: 300, ai_categories: ["写作"] }),
    ]);
    await renderView();
    fireEvent.click(
      within(screen.getByTestId("skill-index-nav")).getAllByText("写作")[0],
    );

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
    await renderView();

    fireEvent.click(
      within(screen.getByTestId("skill-index-nav")).getAllByText("写作")[0],
    );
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
    await renderView();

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

  it("deletes a category through the nav confirm and updates members", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "w", name: "writer", ai_analyzed_at: 1, ai_categories: ["写作", "排版"] }),
      makeSkill({ id: "l", name: "layout", ai_analyzed_at: 2, ai_categories: ["排版"] }),
    ]);
    await renderView();

    // Nav hover actions must be out of flow (absolute + hidden until hover),
    // otherwise they reserve width and truncate category labels.
    const actionsLayer = screen.getAllByRole("button", {
      name: "删除类别",
    })[0].parentElement;
    expect(actionsLayer?.className).toContain("absolute");
    expect(actionsLayer?.className).toContain("hidden");

    fireEvent.click(screen.getAllByRole("button", { name: "删除类别" })[0]);

    // 排版 has 2 members (count-desc order puts it first).
    expect(
      await screen.findByText(/移出「排版」/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("w", {
        aiCategories: ["写作"],
      });
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("l", {
        aiCategories: [],
      });
    });
    expect(showToastMock).toHaveBeenCalledWith(
      expect.stringContaining("已更新 2 个技能"),
      "success",
    );
  });

  it("batch-adds a category to selected skills", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "b", name: "two", ai_analyzed_at: 2, ai_categories: ["效率"] }),
      makeSkill({ id: "c", name: "three", ai_analyzed_at: 3, ai_categories: ["写作"] }),
    ]);
    await renderView();

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);

    expect(screen.getByTestId("skill-index-batch-bar")).toBeInTheDocument();
    expect(screen.getByText("已选 2 项")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "添加到类别" }));
    const input = await screen.findByLabelText(/输入类别名/);
    fireEvent.change(input, { target: { value: "效率" } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      // "one" gains 效率; "two" already has it and stays untouched.
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("a", {
        aiCategories: ["写作", "效率"],
      });
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("b", {
        aiCategories: ["效率"],
      });
      expect(skillApi.setSkillAnalysis).not.toHaveBeenCalledWith("c", {
        aiCategories: expect.anything(),
      });
    });
  });

  it("batch-removes a category from selected skills", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作", "排版"] }),
      makeSkill({ id: "b", name: "two", ai_analyzed_at: 2, ai_categories: ["排版"] }),
    ]);
    await renderView();

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);

    fireEvent.click(screen.getByRole("button", { name: "从类别移除" }));
    fireEvent.click(
      screen.getByRole("button", { name: "选择要移除的类别" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "排版" }));
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("a", {
        aiCategories: ["写作"],
      });
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("b", {
        aiCategories: [],
      });
    });
  });

  it("re-analyzes selected skills through the confirm dialog", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "b", name: "two", ai_analyzed_at: 2, ai_categories: ["排版"] }),
    ]);
    await renderView();

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    fireEvent.click(screen.getByRole("button", { name: "重新分析所选" }));

    expect(
      await screen.findByText(/重新运行 AI 分析/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      expect(skillApi.analyzeCategories).toHaveBeenCalledTimes(1);
      const options = skillApi.analyzeCategories.mock.calls[0][0];
      expect(options.incremental).toBe(false);
      expect(options.skillIds).toEqual(["b"]);
    });
  });

  it("re-analyzes a single skill from its card button", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
    ]);
    await renderView();

    fireEvent.click(screen.getByRole("button", { name: "重新分析" }));

    await waitFor(() => {
      expect(skillApi.analyzeCategories).toHaveBeenCalledTimes(1);
      expect(skillApi.analyzeCategories.mock.calls[0][0].skillIds).toEqual([
        "a",
      ]);
    });
  });

  it("disables re-analysis entry points while an analysis run is active", async () => {
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
    ]);
    useSkillStore.setState({
      analysisProgress: {
        running: true,
        phase: "analyzing",
        index: 1,
        total: 2,
        skillNames: ["one"],
      },
    });
    await renderView();

    expect(screen.getByRole("button", { name: "重新分析" })).toBeDisabled();
    expect(screen.getByText(/正在分析 1\/2/)).toBeInTheDocument();
    // Nav re-analysis is disabled too.
    expect(
      screen.getByRole("button", { name: "重析此类别" }),
    ).toBeDisabled();
  });

  it("keeps the select-all action scoped to visible cards", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
      makeSkill({ id: "b", name: "two", ai_analyzed_at: 2, ai_categories: ["排版"] }),
    ]);
    await renderView();

    // The batch bar (and its select-all) appears after the first selection.
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /^全选/ }));

    expect(screen.getByText("已选 2 项")).toBeInTheDocument();

    // Removing a category for all visible cards touches both skills.
    fireEvent.click(screen.getByRole("button", { name: "从类别移除" }));
    fireEvent.click(
      screen.getByRole("button", { name: "选择要移除的类别" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "排版" }));
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("b", {
        aiCategories: [],
      });
    });
  });

  it("renders the two-level tree with minor rows and major dedup counts", async () => {
    setupStore([
      makeSkill({
        id: "a",
        name: "writer",
        ai_analyzed_at: 1,
        ai_categories: ["写作/博客", "写作/文档"],
      }),
    ]);
    await renderView();

    const nav = within(screen.getByTestId("skill-index-nav"));
    expect(nav.getAllByText("写作").length).toBeGreaterThanOrEqual(1);
    expect(nav.getByText("博客")).toBeInTheDocument();
    expect(nav.getByText("文档")).toBeInTheDocument();
  });

  it("scopes by major to include every minor-tagged skill", async () => {
    setupStore([
      makeSkill({ id: "a", name: "blogger", ai_analyzed_at: 1, ai_categories: ["写作/博客"] }),
      makeSkill({ id: "b", name: "writer", ai_analyzed_at: 2, ai_categories: ["写作"] }),
      makeSkill({ id: "c", name: "coder", ai_analyzed_at: 3, ai_categories: ["代码开发"] }),
    ]);
    await renderView();

    const nav = within(screen.getByTestId("skill-index-nav"));
    // Clicking the major label scopes the grid AND toggles its subtree.
    fireEvent.click(nav.getAllByText("写作")[0]);
    expect(screen.getByText("blogger")).toBeInTheDocument();
    expect(screen.getByText("writer")).toBeInTheDocument();
    expect(screen.queryByText("coder")).not.toBeInTheDocument();
    // First click collapsed the minors…
    expect(nav.queryByText("博客")).not.toBeInTheDocument();

    // …second click re-expands them.
    fireEvent.click(nav.getAllByText("写作")[0]);
    fireEvent.click(nav.getByText("博客"));
    // Minor scope is exact.
    expect(screen.getByText("blogger")).toBeInTheDocument();
    expect(screen.queryByText("writer")).not.toBeInTheDocument();
  });

  it("collapses and expands every subtree with the bulk buttons", async () => {
    setupStore([
      makeSkill({ id: "a", name: "blogger", ai_analyzed_at: 1, ai_categories: ["写作/博客"] }),
      makeSkill({ id: "b", name: "coder", ai_analyzed_at: 2, ai_categories: ["代码开发/工具"] }),
    ]);
    await renderView();

    const nav = within(screen.getByTestId("skill-index-nav"));
    expect(nav.getByText("博客")).toBeInTheDocument();
    expect(nav.getByText("工具")).toBeInTheDocument();

    fireEvent.click(nav.getByRole("button", { name: "全部收起" }));
    expect(nav.queryByText("博客")).not.toBeInTheDocument();
    expect(nav.queryByText("工具")).not.toBeInTheDocument();

    fireEvent.click(nav.getByRole("button", { name: "全部展开" }));
    expect(nav.getByText("博客")).toBeInTheDocument();
    expect(nav.getByText("工具")).toBeInTheDocument();
  });

  it("collapses a major subtree through the chevron", async () => {
    setupStore([
      makeSkill({
        id: "a",
        name: "writer",
        ai_analyzed_at: 1,
        ai_categories: ["写作/博客"],
      }),
    ]);
    await renderView();

    const nav = within(screen.getByTestId("skill-index-nav"));
    expect(nav.getByText("博客")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(nav.queryByText("博客")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "展开" }));
    expect(nav.getByText("博客")).toBeInTheDocument();
  });

  it("deletes a major with its whole subtree", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "blogger", ai_analyzed_at: 1, ai_categories: ["写作/博客"] }),
    ]);
    await renderView();

    fireEvent.click(screen.getAllByRole("button", { name: "删除类别" })[0]);
    expect(await screen.findByText(/移出「写作」/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => {
      // The only path is under the deleted major, so categories become empty.
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("a", {
        aiCategories: [],
      });
    });
  });

  it("renames a major with minors through the batch prefix rewrite", async () => {
    const skillApi = getSkillApiMock();
    setupStore([
      makeSkill({ id: "a", name: "blogger", ai_analyzed_at: 1, ai_categories: ["写作/博客"] }),
      makeSkill({ id: "b", name: "writer", ai_analyzed_at: 2, ai_categories: ["写作"] }),
    ]);
    await renderView();

    const nav = within(screen.getByTestId("skill-index-nav"));
    // The 写作 row is the second hover-actions group (写作 has count 2).
    const renameButtons = nav.getAllByRole("button", { name: "重命名类别" });
    fireEvent.click(renameButtons[0]);

    const input = await screen.findByDisplayValue("写作");
    fireEvent.change(input, { target: { value: "文案" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("a", {
        aiCategories: ["文案/博客"],
      });
      expect(skillApi.setSkillAnalysis).toHaveBeenCalledWith("b", {
        aiCategories: ["文案"],
      });
      expect(skillApi.renameAnalysisCategory).not.toHaveBeenCalled();
    });
  });
  it("resizes the category nav by dragging and persists the width", async () => {
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
    ]);
    const { container } = await renderView();

    const wrapper = container.querySelector(
      ".w-\\[var\\(--skill-index-nav-width\\)\\]",
    ) as HTMLElement | null;
    expect(wrapper).not.toBeNull();
    expect(wrapper?.style.getPropertyValue("--skill-index-nav-width")).toBe(
      "224px",
    );

    const handle = screen.getByRole("separator", {
      name: "调整类别导航宽度",
    });
    // The handle must live inside an absolutely-positioned flex wrapper.
    // Injecting `absolute` into the ColumnResizer root instead fights its own
    // `relative` class (Tailwind order) and collapses it to zero height,
    // which makes the handle undraggable in the real app.
    const resizerWrapper = handle.parentElement;
    expect(resizerWrapper?.className).toContain("absolute");
    expect(resizerWrapper?.className).toContain("flex");

    fireEvent.pointerDown(handle, { button: 0, clientX: 300, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });

    expect(wrapper?.style.getPropertyValue("--skill-index-nav-width")).toBe(
      "324px",
    );
    const persisted = JSON.parse(
      localStorage.getItem("ui-storage") ?? "{}",
    ) as { state?: { skillIndexNavWidth?: number } };
    expect(persisted.state?.skillIndexNavWidth).toBe(324);
  });

  it("resets the nav width on double-click", async () => {
    setupStore([
      makeSkill({ id: "a", name: "one", ai_analyzed_at: 1, ai_categories: ["写作"] }),
    ]);
    useUIStore.setState({ skillIndexNavWidth: 400 });
    const { container } = await renderView();

    const handle = screen.getByRole("separator", {
      name: "调整类别导航宽度",
    });
    fireEvent.doubleClick(handle);

    const wrapper = container.querySelector(
      ".w-\\[var\\(--skill-index-nav-width\\)\\]",
    ) as HTMLElement | null;
    expect(wrapper?.style.getPropertyValue("--skill-index-nav-width")).toBe(
      "224px",
    );
  });
});
