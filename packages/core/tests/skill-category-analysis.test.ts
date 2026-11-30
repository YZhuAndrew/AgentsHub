import { describe, expect, it, vi } from "vitest";

import type { AIChatMessage } from "../src/ai-client";
import {
  computeSkillAnalysisContentHash,
  normalizeAnalysisCategories,
  normalizeAnalysisSummary,
  parseSkillAnalysisResponse,
  buildSkillAnalysisPrompt,
  runSkillCategoryAnalysis,
  SKILL_ANALYSIS_MAX_CATEGORIES,
  SKILL_ANALYSIS_MAX_CATEGORY_LENGTH,
  type SkillAnalysisChatClient,
  type SkillAnalysisInputSkill,
} from "../src/skills/skill-category-analysis";

const makeSkill = (
  id: string,
  name: string,
  overrides: Partial<SkillAnalysisInputSkill> = {},
): SkillAnalysisInputSkill => ({
  id,
  name,
  description: `${name} 的描述`,
  content: `${name} 的内容`,
  ...overrides,
});

/** Extracts the skill names embedded in the prompt's "[n] name: x" lines. */
const extractNames = (messages: AIChatMessage[]): string[] => {
  const userMessage = messages.find((m) => m.role === "user")!;
  return [...userMessage.content.matchAll(/^\[\d+\] name: (.+)$/gm)].map(
    (m) => m[1],
  );
};

const makeChat = (
  respond: (namesInBatch: string[]) => string,
): SkillAnalysisChatClient & { complete: ReturnType<typeof vi.fn> } => {
  const complete = vi.fn(async (_config, messages: AIChatMessage[]) => ({
    content: respond(extractNames(messages)),
  }));
  return { complete } as SkillAnalysisChatClient & {
    complete: ReturnType<typeof vi.fn>;
  };
};

/** Responds with valid entries only for the given allow-listed names. */
const respondWithNames = (allowed: string[]) => (names: string[]) =>
  JSON.stringify({
    skills: names
      .filter((name) => allowed.includes(name))
      .map((name) => ({ name, categories: ["写作"], summary: "摘要" })),
  });

const aiConfig = {
  provider: "openai",
  apiProtocol: "openai" as const,
  apiKey: "key",
  apiUrl: "https://api.example.com",
  model: "gpt-test",
};

describe("computeSkillAnalysisContentHash", () => {
  it("is stable for identical inputs", () => {
    const skill = makeSkill("1", "writer");
    expect(computeSkillAnalysisContentHash(skill)).toBe(
      computeSkillAnalysisContentHash(makeSkill("2", "writer")),
    );
  });

  it("changes when name, description, or content changes", () => {
    const base = makeSkill("1", "writer");
    expect(computeSkillAnalysisContentHash(base)).not.toBe(
      computeSkillAnalysisContentHash(makeSkill("1", "writer2")),
    );
    expect(computeSkillAnalysisContentHash(base)).not.toBe(
      computeSkillAnalysisContentHash(
        makeSkill("1", "writer", { description: "x" }),
      ),
    );
    expect(computeSkillAnalysisContentHash(base)).not.toBe(
      computeSkillAnalysisContentHash(
        makeSkill("1", "writer", { content: "x" }),
      ),
    );
  });

  it("tolerates missing description and content", () => {
    expect(
      computeSkillAnalysisContentHash({ name: "writer" }),
    ).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("normalizeAnalysisCategories", () => {
  it("returns an empty array for non-array input", () => {
    expect(normalizeAnalysisCategories("写作")).toEqual([]);
    expect(normalizeAnalysisCategories(null)).toEqual([]);
    expect(normalizeAnalysisCategories(undefined)).toEqual([]);
  });

  it("trims, drops empties and non-strings, dedupes, and caps the count", () => {
    const many = [
      " 写作 ",
      "写作",
      "",
      "   ",
      42,
      null,
      "排版",
      "生图配图",
      "数据分析",
      "项目管理",
      "部署",
      "设计",
      "第七个",
    ];
    const result = normalizeAnalysisCategories(many);
    expect(result).toEqual(["写作", "排版", "生图配图", "数据分析", "项目管理", "部署"]);
    expect(result).toHaveLength(SKILL_ANALYSIS_MAX_CATEGORIES);
  });

  it("truncates categories longer than 24 characters", () => {
    const long = "这".repeat(30);
    const result = normalizeAnalysisCategories([long]);
    expect(result).toEqual(["这".repeat(24)]);
  });

  it("dedupes case-insensitively keeping the first form", () => {
    expect(normalizeAnalysisCategories(["Writing", "writing", "WRITING"])).toEqual([
      "Writing",
    ]);
  });

  it("supports CJK and emoji category names", () => {
    expect(normalizeAnalysisCategories(["生图配图", "🎨 配色"])).toEqual([
      "生图配图",
      "🎨 配色",
    ]);
  });

  it("normalizes two-level paths and collapses extra separators", () => {
    expect(normalizeAnalysisCategories(["写作/ 博客 ", "排版//插画"])).toEqual([
      "写作/博客",
      "排版/插画",
    ]);
  });

  it("truncates paths deeper than two levels to the first two segments", () => {
    expect(normalizeAnalysisCategories(["a/b/c/d"])).toEqual(["a/b"]);
  });

  it("drops entries that become empty after path normalization", () => {
    expect(normalizeAnalysisCategories(["///", " / ", "//"])).toEqual([]);
  });

  it("applies the length cap to the joined path", () => {
    const major = "这".repeat(20);
    const result = normalizeAnalysisCategories([`${major}/小类`]);
    expect(result).toEqual([`${major}/小类`.slice(0, SKILL_ANALYSIS_MAX_CATEGORY_LENGTH)]);
  });

  it("keeps a flat label and its child path as distinct entries", () => {
    expect(normalizeAnalysisCategories(["写作", "写作/博客"])).toEqual([
      "写作",
      "写作/博客",
    ]);
  });
});

describe("normalizeAnalysisSummary", () => {
  it("trims and truncates to 200 characters", () => {
    expect(normalizeAnalysisSummary("  摘要  ")).toBe("摘要");
    expect(normalizeAnalysisSummary("长".repeat(300))).toHaveLength(200);
  });

  it("returns an empty string for non-string input", () => {
    expect(normalizeAnalysisSummary(42)).toBe("");
    expect(normalizeAnalysisSummary(null)).toBe("");
  });
});

describe("parseSkillAnalysisResponse", () => {
  it("parses the documented {skills:[...]} shape and ignores rogue fields", () => {
    const entries = parseSkillAnalysisResponse(
      JSON.stringify({
        skills: [
          {
            name: "writer",
            categories: ["写作", "写作", ""],
            summary: "写作技能",
            rogueField: true,
          },
        ],
      }),
    );
    expect(entries).toEqual([
      { name: "writer", categories: ["写作"], summary: "写作技能" },
    ]);
  });

  it("tolerates a bare array response", () => {
    expect(
      parseSkillAnalysisResponse(
        JSON.stringify([{ name: "a", categories: ["写作"], summary: "s" }]),
      ),
    ).toHaveLength(1);
  });

  it("strips markdown code fences", () => {
    const raw =
      '```json\n{"skills":[{"name":"a","categories":["写作"],"summary":"s"}]}\n```';
    expect(parseSkillAnalysisResponse(raw)).toHaveLength(1);
  });

  it("returns an empty array on malformed or unexpected JSON", () => {
    expect(parseSkillAnalysisResponse("{not json")).toEqual([]);
    expect(parseSkillAnalysisResponse("")).toEqual([]);
    expect(parseSkillAnalysisResponse('{"foo":1}')).toEqual([]);
  });

  it("drops entries without a usable name", () => {
    expect(
      parseSkillAnalysisResponse(
        JSON.stringify({
          skills: [
            { name: "  ", categories: ["写作"], summary: "s" },
            { categories: ["写作"], summary: "s" },
            { name: "ok", categories: ["写作"], summary: "s" },
          ],
        }),
      ),
    ).toEqual([{ name: "ok", categories: ["写作"], summary: "s" }]);
  });
});

describe("buildSkillAnalysisPrompt", () => {
  it("embeds every skill name and description in the batch", () => {
    const { system, user } = buildSkillAnalysisPrompt([
      makeSkill("1", "writer"),
      makeSkill("2", "artist"),
    ]);
    expect(system).toContain("JSON");
    expect(user).toContain("[1] name: writer");
    expect(user).toContain("[2] name: artist");
    expect(user).toContain("writer 的描述");
  });

  it("describes the two-level major/minor category format", () => {
    const { system } = buildSkillAnalysisPrompt([makeSkill("1", "writer")]);
    expect(system).toContain("大类/小类");
    expect(system).toContain("写作/博客");
  });

  it("truncates oversized content", () => {
    const long = "x".repeat(5000);
    const { user } = buildSkillAnalysisPrompt([
      makeSkill("1", "writer", { content: long }),
    ]);
    expect(user).not.toContain(long);
    expect(user).toContain("x".repeat(2000));
  });
});

describe("runSkillCategoryAnalysis", () => {
  const baseParams = (overrides: Record<string, unknown> = {}) => ({
    aiConfig,
    chat: undefined as unknown as SkillAnalysisChatClient,
    persist: vi.fn(),
    onProgress: vi.fn(),
    shouldCancel: vi.fn(() => false),
    now: vi.fn(() => 1000),
    sleep: vi.fn(async () => {}),
    ...overrides,
  });

  it("analyzes all skills across batches with progress and persistence", async () => {
    const skills = Array.from({ length: 12 }, (_, i) =>
      makeSkill(`id-${i}`, `skill-${i}`),
    );
    const chat = makeChat((names) =>
      JSON.stringify({
        skills: names.map((name) => ({
          name,
          categories: ["写作"],
          summary: "摘要",
        })),
      }),
    );
    const params = baseParams({ chat });
    const result = await runSkillCategoryAnalysis({ ...params, skills });

    expect(result.cancelled).toBe(false);
    expect(result.failed).toEqual([]);
    expect(result.analyzedSkillIds).toHaveLength(12);
    expect(result.skippedSkillIds).toEqual([]);
    expect(params.persist).toHaveBeenCalledTimes(12);
    expect(params.persist).toHaveBeenCalledWith(
      expect.objectContaining({
        skillId: "id-0",
        categories: ["写作"],
        summary: "摘要",
        analyzedAt: 1000,
        contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );
    expect(chat.complete).toHaveBeenCalledTimes(2);

    const analyzing = params.onProgress.mock.calls
      .map((c) => c[0])
      .filter((d) => d.phase === "analyzing");
    expect(analyzing).toHaveLength(2);
    expect(analyzing[0]).toMatchObject({ index: 1, total: 2 });
    expect(analyzing[0].skillNames).toEqual(
      Array.from({ length: 10 }, (_, i) => `skill-${i}`),
    );
    expect(analyzing[1].skillNames).toEqual(["skill-10", "skill-11"]);
    expect(params.onProgress.mock.calls.map((c) => c[0].phase)).toContain(
      "completed",
    );
    expect(params.sleep).toHaveBeenCalledTimes(1);
  });

  it("skips unchanged analyzed skills in incremental mode", async () => {
    const unchanged = makeSkill("id-0", "skill-0");
    const changed = makeSkill("id-1", "skill-1");
    const fresh = makeSkill("id-2", "skill-2");
    const chat = makeChat(respondWithNames(["skill-1", "skill-2"]));
    const params = baseParams({ chat });

    const result = await runSkillCategoryAnalysis({
      ...params,
      skills: [unchanged, changed, fresh],
      incremental: true,
      storedHashBySkillId: new Map([
        ["id-0", computeSkillAnalysisContentHash(unchanged)],
        ["id-1", "stale-hash"],
      ]),
      analyzedSkillIds: new Set(["id-0", "id-1"]),
    });

    expect(result.skippedSkillIds).toEqual(["id-0"]);
    expect(result.analyzedSkillIds.sort()).toEqual(["id-1", "id-2"]);
    expect(chat.complete).toHaveBeenCalledTimes(1);
    expect(params.persist).not.toHaveBeenCalledWith(
      expect.objectContaining({ skillId: "id-0" }),
    );
  });

  it("re-analyzes unchanged skills that were never analyzed before", async () => {
    const neverAnalyzed = makeSkill("id-0", "skill-0");
    const chat = makeChat(respondWithNames(["skill-0"]));
    const params = baseParams({ chat });

    const result = await runSkillCategoryAnalysis({
      ...params,
      skills: [neverAnalyzed],
      incremental: true,
      storedHashBySkillId: new Map([
        ["id-0", computeSkillAnalysisContentHash(neverAnalyzed)],
      ]),
      analyzedSkillIds: new Set(),
    });

    expect(result.skippedSkillIds).toEqual([]);
    expect(result.analyzedSkillIds).toEqual(["id-0"]);
  });

  it("continues after a failed batch and records per-skill failures", async () => {
    const complete = vi.fn(async (_config, messages: AIChatMessage[]) => {
      const names = extractNames(messages);
      if (names.includes("bad")) throw new Error("AI request failed: boom");
      return { content: respondWithNames(names)(names) };
    });
    const params = baseParams({
      chat: { complete } as unknown as SkillAnalysisChatClient,
    });

    const result = await runSkillCategoryAnalysis({
      ...params,
      skills: [makeSkill("id-0", "bad"), makeSkill("id-1", "good")],
      batchSize: 1,
    });

    expect(result.cancelled).toBe(false);
    expect(result.failed).toEqual([
      { skillId: "id-0", message: expect.stringContaining("boom") },
    ]);
    expect(result.analyzedSkillIds).toEqual(["id-1"]);
    expect(params.persist).toHaveBeenCalledTimes(1);
  });

  it("fails skills the model omitted from its response", async () => {
    const skills = [makeSkill("id-0", "forgotten"), makeSkill("id-1", "kept")];
    const chat = makeChat(respondWithNames(["kept"]));
    const params = baseParams({ chat });

    const result = await runSkillCategoryAnalysis({ ...params, skills });

    expect(result.analyzedSkillIds).toEqual(["id-1"]);
    expect(result.failed).toEqual([
      { skillId: "id-0", message: expect.stringContaining("forgotten") },
    ]);
  });

  it("fails skills whose only categories are invalid", async () => {
    const skills = [makeSkill("id-0", "empty-cats"), makeSkill("id-1", "kept")];
    const chat = makeChat((names) =>
      JSON.stringify({
        skills: names.map((name) => ({
          name,
          categories: name === "empty-cats" ? ["", 42] : ["写作"],
          summary: "s",
        })),
      }),
    );
    const params = baseParams({ chat });

    const result = await runSkillCategoryAnalysis({ ...params, skills });

    expect(result.analyzedSkillIds).toEqual(["id-1"]);
    expect(result.failed).toEqual([
      {
        skillId: "id-0",
        message: expect.stringContaining("empty-cats"),
      },
    ]);
  });

  it("fails the whole batch when the response is unparseable", async () => {
    const chat = makeChat(() => "not json at all");
    const params = baseParams({ chat });

    const result = await runSkillCategoryAnalysis({
      ...params,
      skills: [makeSkill("id-0", "a")],
    });

    expect(result.analyzedSkillIds).toEqual([]);
    expect(result.failed).toHaveLength(1);
    expect(params.persist).not.toHaveBeenCalled();
  });

  it("stops before further batches when cancelled, keeping prior results", async () => {
    const skills = Array.from({ length: 4 }, (_, i) =>
      makeSkill(`id-${i}`, `skill-${i}`),
    );
    let batchesDone = 0;
    const complete = vi.fn(async (_config, messages: AIChatMessage[]) => {
      batchesDone += 1;
      const names = extractNames(messages);
      return {
        content: JSON.stringify({
          skills: names.map((name) => ({
            name,
            categories: ["写作"],
            summary: "s",
          })),
        }),
      };
    });
    const shouldCancel = vi.fn(() => batchesDone >= 2);
    const params = baseParams({
      chat: { complete } as unknown as SkillAnalysisChatClient,
      shouldCancel,
    });

    const result = await runSkillCategoryAnalysis({
      ...params,
      skills,
      batchSize: 1,
    });

    expect(result.cancelled).toBe(true);
    expect(result.analyzedSkillIds).toEqual(["id-0", "id-1"]);
    expect(batchesDone).toBe(2);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(params.onProgress.mock.calls.map((c) => c[0].phase)).toContain(
      "cancelled",
    );
  });

  it("does not call the AI at all when every skill is skipped", async () => {
    const skill = makeSkill("id-0", "skill-0");
    const chat = makeChat(respondWithNames([]));
    const params = baseParams({ chat });

    const result = await runSkillCategoryAnalysis({
      ...params,
      skills: [skill],
      incremental: true,
      storedHashBySkillId: new Map([
        ["id-0", computeSkillAnalysisContentHash(skill)],
      ]),
      analyzedSkillIds: new Set(["id-0"]),
    });

    expect(result.skippedSkillIds).toEqual(["id-0"]);
    expect(result.cancelled).toBe(false);
    expect(chat.complete).not.toHaveBeenCalled();
    expect(params.onProgress.mock.calls.map((c) => c[0].phase)).toContain(
      "completed",
    );
  });
});
