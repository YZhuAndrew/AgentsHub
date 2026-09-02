import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();

vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

const runJobMock = vi.fn();
const cancelJobMock = vi.fn();

vi.mock("../../../src/main/services/skill-category-analysis", () => ({
  runSkillCategoryAnalysisJob: (...args: unknown[]) => runJobMock(...args),
  cancelCategoryAnalysis: (...args: unknown[]) => cancelJobMock(...args),
  isCategoryAnalysisRunning: vi.fn(() => false),
  computeSkillAnalysisContentHash: vi.fn(() => "hash"),
}));

type RegisteredHandlers = Record<string, (...args: unknown[]) => unknown>;

function createSkillDbMock() {
  return {
    getById: vi.fn(),
    getAll: vi.fn().mockReturnValue([]),
    updateAnalysisFields: vi.fn(),
    renameAnalysisCategory: vi.fn(),
  };
}

async function setupAnalysisIpc() {
  vi.resetModules();
  handleMock.mockReset();
  runJobMock.mockReset();
  cancelJobMock.mockReset().mockReturnValue(false);
  const { registerSkillAnalysisHandlers } = await import(
    "../../../src/main/ipc/skill/analysis-handlers"
  );
  const db = createSkillDbMock();
  registerSkillAnalysisHandlers({ db } as never);
  const handlers: RegisteredHandlers = {};
  for (const [channel, handler] of handleMock.mock.calls) {
    handlers[channel as string] = handler as (
      ...args: unknown[]
    ) => unknown;
  }
  return { handlers, db };
}

const validAIConfig = {
  provider: "openai",
  apiProtocol: "openai" as const,
  apiKey: "key",
  apiUrl: "https://api.example.com",
  model: "gpt-test",
};

describe("skill analysis IPC handlers", () => {
  describe("skill:analyzeCategories", () => {
    it("rejects non-object options", async () => {
      const { handlers } = await setupAnalysisIpc();
      await expect(handlers["skill:analyzeCategories"]({}, null)).rejects.toThrow(
        "skill:analyzeCategories requires an options object",
      );
      await expect(
        handlers["skill:analyzeCategories"]({}, [1, 2]),
      ).rejects.toThrow("skill:analyzeCategories requires an options object");
    });

    it("rejects an invalid AI config", async () => {
      const { handlers } = await setupAnalysisIpc();
      await expect(
        handlers["skill:analyzeCategories"]({}, {
          aiConfig: { apiKey: "k", apiUrl: "", model: "m" },
          requestId: "req-1",
        }),
      ).rejects.toThrow(
        "skill:analyzeCategories requires an AI model config with apiKey, apiUrl, and model",
      );
    });

    it("rejects an empty requestId", async () => {
      const { handlers } = await setupAnalysisIpc();
      await expect(
        handlers["skill:analyzeCategories"]({}, {
          aiConfig: validAIConfig,
          requestId: "  ",
        }),
      ).rejects.toThrow(
        "skill:analyzeCategories requires a non-empty requestId",
      );
    });

    it("runs the job with normalized options and forwards progress", async () => {
      const { handlers } = await setupAnalysisIpc();
      const sendMock = vi.fn();
      runJobMock.mockImplementation(async (_db, options) => {
        options.onProgress({ phase: "analyzing", index: 1, total: 2 });
        return {
          analyzedSkillIds: [],
          skippedSkillIds: [],
          failed: [],
          cancelled: false,
        };
      });

      const result = (await handlers["skill:analyzeCategories"](
        { sender: { send: sendMock } },
        {
          aiConfig: validAIConfig,
          incremental: true,
          requestId: "req-42",
        },
      )) as { cancelled: boolean };

      expect(result.cancelled).toBe(false);
      expect(runJobMock).toHaveBeenCalledTimes(1);
      const [dbArg, optionsArg] = runJobMock.mock.calls[0];
      expect(dbArg).toBeDefined();
      expect(optionsArg.requestId).toBe("req-42");
      expect(optionsArg.incremental).toBe(true);
      expect(optionsArg.aiConfig).toEqual(validAIConfig);

      expect(sendMock).toHaveBeenCalledWith(
        "skill:analyzeCategories:progress",
        { phase: "analyzing", index: 1, total: 2, requestId: "req-42" },
      );
    });

    it("rejects invalid skillIds and dedupes valid ones", async () => {
      const { handlers } = await setupAnalysisIpc();
      runJobMock.mockResolvedValue({
        analyzedSkillIds: [],
        skippedSkillIds: [],
        failed: [],
        cancelled: false,
      });

      await expect(
        handlers["skill:analyzeCategories"]({}, {
          aiConfig: validAIConfig,
          requestId: "req-1",
          skillIds: "not-an-array",
        }),
      ).rejects.toThrow(
        "skill:analyzeCategories skillIds must be an array of non-empty strings",
      );
      await expect(
        handlers["skill:analyzeCategories"]({}, {
          aiConfig: validAIConfig,
          requestId: "req-1",
          skillIds: ["id-1", ""],
        }),
      ).rejects.toThrow(
        "skill:analyzeCategories skillIds must be an array of non-empty strings",
      );

      await handlers["skill:analyzeCategories"](
        { sender: { send: vi.fn() } },
        { aiConfig: validAIConfig, requestId: "req-1", skillIds: [" b ", "a", "b"] },
      );
      expect(runJobMock.mock.calls[0][1].skillIds).toEqual(["b", "a"]);
    });

    it("omits skillIds when not provided", async () => {
      const { handlers } = await setupAnalysisIpc();
      runJobMock.mockResolvedValue({
        analyzedSkillIds: [],
        skippedSkillIds: [],
        failed: [],
        cancelled: false,
      });

      await handlers["skill:analyzeCategories"](
        { sender: { send: vi.fn() } },
        { aiConfig: validAIConfig, requestId: "req-1" },
      );
      expect(runJobMock.mock.calls[0][1].skillIds).toBeUndefined();
    });

    it("defaults incremental to false", async () => {
      const { handlers } = await setupAnalysisIpc();
      runJobMock.mockResolvedValue({
        analyzedSkillIds: [],
        skippedSkillIds: [],
        failed: [],
        cancelled: false,
      });

      await handlers["skill:analyzeCategories"](
        { sender: { send: vi.fn() } },
        { aiConfig: validAIConfig, requestId: "req-1" },
      );

      expect(runJobMock.mock.calls[0][1].incremental).toBe(false);
    });
  });

  describe("skill:analyzeCategories:cancel", () => {
    it("delegates to the job cancel and reports whether one was running", async () => {
      const { handlers } = await setupAnalysisIpc();
      cancelJobMock.mockReturnValue(true);
      await expect(
        handlers["skill:analyzeCategories:cancel"](),
      ).resolves.toBe(true);
      expect(cancelJobMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("skill:setSkillAnalysis", () => {
    it("rejects invalid skillId and params", async () => {
      const { handlers } = await setupAnalysisIpc();
      await expect(
        handlers["skill:setSkillAnalysis"]({}, "", { aiCategories: [] }),
      ).rejects.toThrow("skill:setSkillAnalysis requires a non-empty skillId");
      await expect(
        handlers["skill:setSkillAnalysis"]({}, "id-1", null),
      ).rejects.toThrow("skill:setSkillAnalysis requires a params object");
      await expect(
        handlers["skill:setSkillAnalysis"]({}, "id-1", { aiCategories: "x" }),
      ).rejects.toThrow(
        "skill:setSkillAnalysis requires aiCategories as a string array",
      );
    });

    it("rejects a missing skill and a non-string summary", async () => {
      const { handlers, db } = await setupAnalysisIpc();
      db.getById.mockReturnValue(null);
      await expect(
        handlers["skill:setSkillAnalysis"]({}, "missing", {
          aiCategories: [],
        }),
      ).rejects.toThrow("Skill not found: missing");

      db.getById.mockReturnValue({ id: "id-1" });
      await expect(
        handlers["skill:setSkillAnalysis"]({}, "id-1", {
          aiCategories: [],
          aiSummary: 42,
        }),
      ).rejects.toThrow("skill:setSkillAnalysis aiSummary must be a string or null");
    });

    it("normalizes categories, preserves hash, and marks analyzed", async () => {
      const { handlers, db } = await setupAnalysisIpc();
      db.getById.mockReturnValue({
        id: "id-1",
        ai_analysis_content_hash: "stored-hash",
        ai_analysis_summary: "old summary",
      });
      db.updateAnalysisFields.mockReturnValue({ id: "id-1" });

      const result = (await handlers["skill:setSkillAnalysis"]({}, "id-1", {
        aiCategories: [" 写作 ", "", "dup", "dup", "写作"],
      })) as unknown;

      expect(result).toEqual({ id: "id-1" });
      const fields = db.updateAnalysisFields.mock.calls[0][1];
      expect(fields.aiCategories).toEqual(["写作", "dup"]);
      expect(fields.contentHash).toBe("stored-hash");
      expect(typeof fields.analyzedAt).toBe("number");
      // Summary falls back to the existing one when omitted
      expect(fields.aiSummary).toBe("old summary");
    });

    it("clears the summary when explicitly null", async () => {
      const { handlers, db } = await setupAnalysisIpc();
      db.getById.mockReturnValue({
        id: "id-1",
        ai_analysis_content_hash: null,
        ai_analysis_summary: "old",
      });

      await handlers["skill:setSkillAnalysis"]({}, "id-1", {
        aiCategories: ["写作"],
        aiSummary: null,
      });

      expect(db.updateAnalysisFields.mock.calls[0][1].aiSummary).toBeNull();
    });
  });

  describe("skill:renameAnalysisCategory", () => {
    it("rejects empty category names", async () => {
      const { handlers } = await setupAnalysisIpc();
      await expect(
        handlers["skill:renameAnalysisCategory"]({}, "  ", "写作"),
      ).rejects.toThrow(
        "skill:renameAnalysisCategory requires a non-empty source category",
      );
      await expect(
        handlers["skill:renameAnalysisCategory"]({}, "写作", ""),
      ).rejects.toThrow(
        "skill:renameAnalysisCategory requires a non-empty target category",
      );
    });

    it("delegates to the DB rename and returns the count", async () => {
      const { handlers, db } = await setupAnalysisIpc();
      db.renameAnalysisCategory.mockReturnValue(3);

      await expect(
        handlers["skill:renameAnalysisCategory"]({}, "配图", "生图"),
      ).resolves.toEqual({ renamed: 3 });
      expect(db.renameAnalysisCategory).toHaveBeenCalledWith("配图", "生图");
    });
  });
});
