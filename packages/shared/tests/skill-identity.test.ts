import assert from "node:assert/strict";
import test from "node:test";

import { shouldIgnoreSkillDirectoryEntry } from "@prompthub/shared/utils/skill-identity";

test("ignores the canonical workspace bundle-hash marker", () => {
  assert.equal(shouldIgnoreSkillDirectoryEntry(".canonical-bundle-hash"), true);
  assert.equal(
    shouldIgnoreSkillDirectoryEntry("nested/.canonical-bundle-hash"),
    true,
  );
});

test("does not ignore regular package content", () => {
  assert.equal(shouldIgnoreSkillDirectoryEntry("SKILL.md"), false);
  assert.equal(shouldIgnoreSkillDirectoryEntry("scripts/run.sh"), false);
});
