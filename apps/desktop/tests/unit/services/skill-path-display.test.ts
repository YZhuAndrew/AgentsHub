import { describe, expect, it } from "vitest";

import { inferScannedSkillDisplayPath } from "../../../src/renderer/services/skill-path-display";

describe("inferScannedSkillDisplayPath", () => {
  it("keeps the hidden source directory for .agents/skills paths", () => {
    expect(
      inferScannedSkillDisplayPath("/tmp/novel/.agents/skills/novel-auditor"),
    ).toBe(".../.agents/skills/novel-auditor");
  });

  it("keeps the hidden source directory for .claude/skills paths", () => {
    expect(
      inferScannedSkillDisplayPath("/tmp/novel/.claude/skills/novel-auditor"),
    ).toBe(".../.claude/skills/novel-auditor");
  });

  it("keeps the last three segments for regular nested paths", () => {
    expect(
      inferScannedSkillDisplayPath("/tmp/novel/skills/novel-auditor"),
    ).toBe(".../novel/skills/novel-auditor");
  });

  it("returns deep paths longer than three segments truncated to three", () => {
    expect(
      inferScannedSkillDisplayPath("/home/user/project/packages/app/skills/x"),
    ).toBe(".../app/skills/x");
  });

  it("returns the full path without prefix when it has exactly three segments", () => {
    expect(inferScannedSkillDisplayPath("/tmp/skills/novel-auditor")).toBe(
      "/tmp/skills/novel-auditor",
    );
  });

  it("returns the full path without prefix when it has fewer than three segments", () => {
    expect(inferScannedSkillDisplayPath("/novel-auditor")).toBe(
      "/novel-auditor",
    );
    expect(inferScannedSkillDisplayPath("novel-auditor")).toBe(
      "novel-auditor",
    );
  });

  it("normalizes Windows backslash separators", () => {
    expect(
      inferScannedSkillDisplayPath("C:\\tmp\\novel\\.agents\\skills\\auditor"),
    ).toBe(".../.agents/skills/auditor");
  });

  it("ignores trailing separators when counting segments", () => {
    expect(
      inferScannedSkillDisplayPath("/tmp/novel/.agents/skills/auditor/"),
    ).toBe(".../.agents/skills/auditor");
  });

  it("returns an empty string for empty input", () => {
    expect(inferScannedSkillDisplayPath("")).toBe("");
  });
});
