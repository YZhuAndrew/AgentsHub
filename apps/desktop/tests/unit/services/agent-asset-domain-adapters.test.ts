import { beforeEach, describe, expect, it } from "vitest";

import type { AgentScannedSkill } from "@agentshub/shared/types";
import {
  agentAssetAggregationService,
  createAgentAssetDomainAdapters,
  readAgentAssetAggregate,
} from "../../../src/renderer/services/agent-asset-domain-adapters";
import { useMcpStore } from "../../../src/renderer/stores/mcp.store";
import { useRulesStore } from "../../../src/renderer/stores/rules.store";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import {
  createScannedSkillFixture,
  createSkillFixture,
} from "../../fixtures/skills";

function scannedSkill(
  name: string,
  localPath: string,
  options: Partial<AgentScannedSkill> = {},
): AgentScannedSkill {
  return {
    ...createScannedSkillFixture({
      name,
      localPath,
      filePath: `${localPath}/SKILL.md`,
    }),
    installMode: "copy",
    platformSkillPath: localPath,
    ...options,
  };
}

function seedCanonicalDomains(): void {
  useSkillStore.setState({
    skills: [
      createSkillFixture({
        id: "managed-skill",
        name: "managed",
        local_repo_path: "/managed/skill",
      }),
    ],
    agentScanState: {
      claude: {
        isScanning: false,
        result: {
          platform: null as never,
          skillsDir: "~/.claude/skills",
          scannedSkills: [
            scannedSkill("managed", "/managed/skill"),
            scannedSkill("external", "~/.claude/skills/external"),
          ],
        },
      },
    },
  });
  useMcpStore.setState({
    targetPresets: [
      {
        id: "claude-global",
        label: "Claude Code",
        path: "~/.claude.json",
        platformId: "claude",
        scope: "global",
        target: "claude",
      },
    ],
    targetStatus: [
      {
        exists: true,
        path: "~/.claude.json",
        presetId: "claude-global",
        serverNames: ["filesystem", "github"],
      },
    ],
  });
  useRulesStore.setState({
    files: [
      {
        description: "Claude rules",
        exists: true,
        group: "assistant",
        id: "claude-global",
        name: "CLAUDE.md",
        path: "~/.claude/CLAUDE.md",
        platformDescription: "Claude Code",
        platformIcon: "Sparkles",
        platformId: "claude",
        platformName: "Claude Code",
        syncStatus: "out-of-sync",
      },
    ],
  });
}

describe("renderer Agent asset domain adapters", () => {
  beforeEach(() => {
    seedCanonicalDomains();
  });


  it("re-reads canonical state instead of retaining a second inventory", async () => {
    const first = await agentAssetAggregationService.listForTarget("claude");
    useMcpStore.setState({
      targetStatus: [
        {
          exists: true,
          path: "~/.claude.json",
          presetId: "claude-global",
          serverNames: ["new-server"],
        },
      ],
    });

    const second = await agentAssetAggregationService.listForTarget("claude");

    expect(
      first.domains.find((domain) => domain.kind === "mcp")?.items,
    ).toHaveLength(2);
    expect(
      second.domains.find((domain) => domain.kind === "mcp")?.items,
    ).toEqual([
      expect.objectContaining({ id: "new-server", label: "new-server" }),
    ]);
  });





  it("rejects direct application through every read-only adapter", async () => {
    for (const adapter of createAgentAssetDomainAdapters()) {
      await expect(
        adapter.applyAction({
          operationId: "operation",
          input: {
            action: "install",
            assetId: "asset",
            kind: adapter.kind,
            options: {},
            platformId: "claude",
          },
          status: "ready",
          warnings: [],
        }),
      ).rejects.toThrow(`Inline ${adapter.kind} actions are not available`);
    }
  });
});
