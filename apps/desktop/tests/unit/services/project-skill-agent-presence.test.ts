import { describe, expect, it } from "vitest";

import {
  matchesProjectAgentFilter,
  resolveDeployedPlatformIds,
} from "../../../src/renderer/services/project-skill-agent-presence";

describe("resolveDeployedPlatformIds", () => {
  it("returns an empty list for missing or empty status maps", () => {
    expect(resolveDeployedPlatformIds(null, ["claude", "codex"])).toEqual([]);
    expect(resolveDeployedPlatformIds(undefined, ["claude"])).toEqual([]);
    expect(resolveDeployedPlatformIds({}, ["claude"])).toEqual([]);
  });

  it("keeps only platforms whose install status is true", () => {
    const status = { claude: true, codex: false, gemini: true };
    expect(resolveDeployedPlatformIds(status, ["claude", "codex", "gemini"])).toEqual([
      "claude",
      "gemini",
    ]);
  });

  it("skips platform ids missing from the known platform list", () => {
    const status = { claude: true, "agent-skills-global": true, ghost: true };
    expect(resolveDeployedPlatformIds(status, ["claude"])).toEqual(["claude"]);
  });

  it("orders the result by the known platform order, not map insertion order", () => {
    const status = { codex: true, claude: true };
    expect(resolveDeployedPlatformIds(status, ["claude", "codex"])).toEqual([
      "claude",
      "codex",
    ]);
    expect(resolveDeployedPlatformIds(status, ["codex", "claude"])).toEqual([
      "codex",
      "claude",
    ]);
  });

  it("treats non-boolean truthy statuses conservatively as not deployed", () => {
    const status = { claude: "yes", codex: 1 } as unknown as Record<
      string,
      boolean
    >;
    expect(resolveDeployedPlatformIds(status, ["claude", "codex"])).toEqual([]);
  });
});

describe("matchesProjectAgentFilter", () => {
  const deployedRow = {
    isInMySkills: true,
    deployedPlatforms: { claude: true, codex: false },
  };
  const managedUndeployedRow = {
    isInMySkills: true,
    deployedPlatforms: { claude: false },
  };
  const managedNoStatusRow = {
    isInMySkills: true,
    deployedPlatforms: null,
  };
  const unmanagedRow = {
    isInMySkills: false,
    deployedPlatforms: null,
  };

  it("lets every row through when the filter is all", () => {
    for (const row of [
      deployedRow,
      managedUndeployedRow,
      managedNoStatusRow,
      unmanagedRow,
    ]) {
      expect(matchesProjectAgentFilter(row, "all")).toBe(true);
    }
  });

  it("matches undeployed rows for the undeployed filter", () => {
    expect(matchesProjectAgentFilter(managedUndeployedRow, "undeployed")).toBe(
      true,
    );
    expect(matchesProjectAgentFilter(managedNoStatusRow, "undeployed")).toBe(
      true,
    );
    expect(matchesProjectAgentFilter(unmanagedRow, "undeployed")).toBe(true);
  });

  it("excludes managed rows with at least one deployment from undeployed", () => {
    expect(matchesProjectAgentFilter(deployedRow, "undeployed")).toBe(false);
  });

  it("matches a specific platform only for managed rows deployed there", () => {
    expect(matchesProjectAgentFilter(deployedRow, "claude")).toBe(true);
    expect(matchesProjectAgentFilter(deployedRow, "codex")).toBe(false);
  });

  it("excludes unmanaged rows from specific platform filters", () => {
    expect(matchesProjectAgentFilter(unmanagedRow, "claude")).toBe(false);
  });

  it("excludes managed rows without status details from specific platform filters", () => {
    expect(matchesProjectAgentFilter(managedNoStatusRow, "claude")).toBe(false);
  });

  it("treats non-boolean truthy statuses as not deployed for platform filters", () => {
    const row = {
      isInMySkills: true,
      deployedPlatforms: { claude: "yes" } as unknown as Record<string, boolean>,
    };
    expect(matchesProjectAgentFilter(row, "claude")).toBe(false);
  });
});
