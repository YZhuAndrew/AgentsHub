import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_SKILL_PACKAGE_MAX_FILE_MB,
  MAX_SKILL_PACKAGE_MAX_FILE_MB,
  MIN_SKILL_PACKAGE_MAX_FILE_MB,
  normalizeSkillPackageMaxFileMb,
} from "@agentshub/shared/types/settings";

test("normalizeSkillPackageMaxFileMb keeps in-range integers untouched", () => {
  assert.equal(normalizeSkillPackageMaxFileMb(64), 64);
  assert.equal(normalizeSkillPackageMaxFileMb(1), MIN_SKILL_PACKAGE_MAX_FILE_MB);
  assert.equal(
    normalizeSkillPackageMaxFileMb(1024),
    MAX_SKILL_PACKAGE_MAX_FILE_MB,
  );
});

test("normalizeSkillPackageMaxFileMb clamps out-of-range values", () => {
  assert.equal(normalizeSkillPackageMaxFileMb(0), MIN_SKILL_PACKAGE_MAX_FILE_MB);
  assert.equal(normalizeSkillPackageMaxFileMb(-5), MIN_SKILL_PACKAGE_MAX_FILE_MB);
  assert.equal(normalizeSkillPackageMaxFileMb(99999), MAX_SKILL_PACKAGE_MAX_FILE_MB);
});

test("normalizeSkillPackageMaxFileMb rounds fractions and falls back on non-numeric input", () => {
  assert.equal(normalizeSkillPackageMaxFileMb(64.4), 64);
  assert.equal(normalizeSkillPackageMaxFileMb(64.6), 65);
  assert.equal(
    normalizeSkillPackageMaxFileMb("128"),
    128,
    "numeric strings are coerced",
  );
  assert.equal(normalizeSkillPackageMaxFileMb(Number.NaN), DEFAULT_SKILL_PACKAGE_MAX_FILE_MB);
  assert.equal(normalizeSkillPackageMaxFileMb(Infinity), DEFAULT_SKILL_PACKAGE_MAX_FILE_MB);
  assert.equal(normalizeSkillPackageMaxFileMb(undefined), DEFAULT_SKILL_PACKAGE_MAX_FILE_MB);
  assert.equal(normalizeSkillPackageMaxFileMb("abc"), DEFAULT_SKILL_PACKAGE_MAX_FILE_MB);
});
