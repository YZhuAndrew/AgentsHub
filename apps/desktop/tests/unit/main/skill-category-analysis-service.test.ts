import { describe, expect, it } from "vitest";

import {
  filterAnalysisInputsBySkillIds,
} from "../../../src/main/services/skill-category-analysis";
import type { SkillAnalysisInputSkill } from "@agentshub/shared/types";

const inputs: SkillAnalysisInputSkill[] = [
  { id: "a", name: "writer" },
  { id: "b", name: "artist" },
  { id: "c", name: "coder" },
];

describe("filterAnalysisInputsBySkillIds", () => {
  it("returns all inputs for an absent or empty id list", () => {
    expect(filterAnalysisInputsBySkillIds(inputs, undefined)).toHaveLength(3);
    expect(filterAnalysisInputsBySkillIds(inputs, [])).toHaveLength(3);
  });

  it("keeps only the requested skills and ignores unknown ids", () => {
    const filtered = filterAnalysisInputsBySkillIds(inputs, ["b", "zzz"]);
    expect(filtered.map((input) => input.id)).toEqual(["b"]);
  });

  it("preserves the library order regardless of id order", () => {
    const filtered = filterAnalysisInputsBySkillIds(inputs, ["c", "a"]);
    expect(filtered.map((input) => input.id)).toEqual(["a", "c"]);
  });
});
