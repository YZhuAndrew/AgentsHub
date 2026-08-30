import assert from "node:assert/strict";
import test from "node:test";

import { SKILL_PLATFORMS } from "@agentshub/shared/constants/platforms";
import {
  SHARED_SKILL_DISTRIBUTION_TARGETS,
  getSkillDistributionTargets,
} from "@agentshub/shared/constants/skill-distribution-targets";

test("projects the shared target without registering a pseudo-agent", () => {
  assert.equal(
    SKILL_PLATFORMS.some((platform) => platform.id === "agent-skills-global"),
    false,
  );
  assert.deepEqual(SHARED_SKILL_DISTRIBUTION_TARGETS, [
    {
      id: "agent-skills-global",
      kind: "shared",
      name: "Shared Agent Skills",
      maturity: "experimental",
      relativePath: ".agents/skills",
      knownConsumers: ["Warp"],
    },
  ]);
  assert.equal(
    getSkillDistributionTargets().filter(
      (target) => target.id === "agent-skills-global",
    ).length,
    1,
  );
});

test("records shared-directory consumers without platform entries", () => {
  // Agents that natively read ~/.agents/skills (Warp per skills.sh
  // ecosystem research, 2026-08) must be served by the shared target and
  // must never become SKILL_PLATFORMS entries of their own.
  const consumers = SHARED_SKILL_DISTRIBUTION_TARGETS.flatMap(
    (target) => target.knownConsumers,
  );
  assert.ok(consumers.includes("Warp"));
  for (const consumer of consumers) {
    assert.equal(
      SKILL_PLATFORMS.some(
        (platform) => platform.name.toLowerCase() === consumer.toLowerCase(),
      ),
      false,
      `${consumer} reads the shared directory and must not duplicate it as a platform`,
    );
  }
});
