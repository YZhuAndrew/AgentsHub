import { describe, expect, it } from "vitest";
import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import {
  SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET,
  getSkillDistributionTargetName,
} from "../../../src/renderer/services/shared-skill-distribution-target";

/**
 * FR-SHR-001 (skill-platform-shared-consumers): the shared
 * `~/.agents/skills` target surfaces which agents natively read it (Warp)
 * so users see that distributing here already covers them.
 */

function fakeT(
  key: string,
  options?:
    | string
    | (Record<string, unknown> & { defaultValue?: string }),
): string {
  if (typeof options === "string") return options;
  if (options?.defaultValue !== undefined) {
    const value = options.defaultValue;
    return value.replace("{{consumers}}", String(options?.consumers ?? ""));
  }
  return key;
}

describe("getSkillDistributionTargetName", () => {
  it("appends known shared-directory consumers to the shared target label", () => {
    expect(
      getSkillDistributionTargetName(
        SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET,
        fakeT,
      ),
    ).toBe("Shared Agent Skills (Warp)");
  });

  it("keeps the plain label when no consumers are recorded", () => {
    const plainTarget: SkillPlatform = {
      ...SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET,
      id: "other-target",
      name: "Other",
    };
    expect(getSkillDistributionTargetName(plainTarget, fakeT)).toBe("Other");
  });

  it("uses platform names for native platforms unchanged", () => {
    const nativePlatform: SkillPlatform = {
      ...SHARED_AGENT_SKILLS_DISTRIBUTION_TARGET,
      id: "claude",
      name: "Claude Code",
    };
    expect(getSkillDistributionTargetName(nativePlatform, fakeT)).toBe(
      "Claude Code",
    );
  });
});
