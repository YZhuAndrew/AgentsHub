import { describe, expect, it } from "vitest";

import {
  getSkillAnalysisAIConfig,
} from "../../../src/renderer/stores/skill/skill-store-domain";
import { MODEL_ROUTE_DEFINITIONS } from "../../../src/renderer/components/settings/ai-workbench/constants";
import type { AIModelConfig } from "../../../src/renderer/stores/settings/settings-types";

function makeModel(
  id: string,
  overrides: Partial<AIModelConfig> = {},
): AIModelConfig {
  return {
    id,
    provider: "openai",
    apiProtocol: "openai",
    apiKey: `key-${id}`,
    apiUrl: `https://api.example.com/${id}`,
    model: `model-${id}`,
    type: "chat",
    ...overrides,
  } as AIModelConfig;
}

describe("getSkillAnalysisAIConfig", () => {
  it("prefers the explicit skillAnalysis route pick over the default model", () => {
    const config = getSkillAnalysisAIConfig({
      aiModels: [
        makeModel("default", { isDefault: true }),
        makeModel("picked"),
      ],
      modelRouteDefaults: { skillAnalysis: "picked" },
    });
    expect(config).toMatchObject({
      provider: "openai",
      apiKey: "key-picked",
      model: "model-picked",
    });
  });

  it("falls back to the default chat model when the route is unset", () => {
    const config = getSkillAnalysisAIConfig({
      aiModels: [
        makeModel("other"),
        makeModel("default", { isDefault: true }),
      ],
      modelRouteDefaults: {},
    });
    expect(config?.model).toBe("model-default");
  });

  it("falls back to the first chat model when nothing is default", () => {
    const config = getSkillAnalysisAIConfig({
      aiModels: [makeModel("first"), makeModel("second")],
    });
    expect(config?.model).toBe("model-first");
  });

  it("ignores image models", () => {
    const config = getSkillAnalysisAIConfig({
      aiModels: [makeModel("img", { type: "image" })],
    });
    expect(config).toBeUndefined();
  });

  it("returns undefined when the resolved model is incomplete", () => {
    expect(
      getSkillAnalysisAIConfig({
        aiModels: [makeModel("broken", { apiKey: "", isDefault: true })],
        modelRouteDefaults: { skillAnalysis: "broken" },
      }),
    ).toBeUndefined();
    expect(getSkillAnalysisAIConfig({ aiModels: [] })).toBeUndefined();
  });

  it("is exposed as a chat row in the settings model-routing section", () => {
    const row = MODEL_ROUTE_DEFINITIONS.find((item) => item.key === "skillAnalysis");
    expect(row).toMatchObject({ type: "chat" });
    expect(row?.labelKey).toBe("settings.aiWorkbenchRouteSkillAnalysis");
  });
});
