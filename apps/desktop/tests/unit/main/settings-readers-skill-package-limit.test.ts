import { beforeEach, describe, expect, it } from "vitest";

import { DatabaseAdapter, SCHEMA } from "@agentshub/db";
import {
  DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES,
  getCanonicalSkillMaxPackageFileBytes,
  resetCanonicalSkillMaxPackageFileBytes,
} from "@agentshub/core";

import {
  applySkillPackageSizeLimitSetting,
  getSkillPackageMaxFileMbSetting,
} from "../../../src/main/settings/settings-readers";

const BYTES_PER_MB = 1024 * 1024;

describe("skill package size limit settings reader", () => {
  let database: DatabaseAdapter.Database;

  beforeEach(() => {
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
    resetCanonicalSkillMaxPackageFileBytes();
  });

  function insertSetting(key: string, value: string): void {
    database
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(key, value);
  }

  it("returns the default when the setting is absent", () => {
    expect(getSkillPackageMaxFileMbSetting(database)).toBe(64);
  });

  it("returns the stored value when valid", () => {
    insertSetting("skillPackageMaxFileMb", "128");
    expect(getSkillPackageMaxFileMbSetting(database)).toBe(128);
  });

  it("clamps out-of-range stored values", () => {
    insertSetting("skillPackageMaxFileMb", "5000");
    expect(getSkillPackageMaxFileMbSetting(database)).toBe(1024);

    insertSetting("skillPackageMaxFileMb", "0");
    expect(getSkillPackageMaxFileMbSetting(database)).toBe(1);
  });

  it("falls back to the default for corrupt or non-numeric stored values", () => {
    insertSetting("skillPackageMaxFileMb", "{not json");
    expect(getSkillPackageMaxFileMbSetting(database)).toBe(64);

    insertSetting("skillPackageMaxFileMb", '"abc"');
    expect(getSkillPackageMaxFileMbSetting(database)).toBe(64);
  });

  it("applies the stored limit to the canonical Skill library in bytes", () => {
    insertSetting("skillPackageMaxFileMb", "128");
    applySkillPackageSizeLimitSetting(database);
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(128 * BYTES_PER_MB);

    insertSetting("skillPackageMaxFileMb", "{not json");
    applySkillPackageSizeLimitSetting(database);
    expect(getCanonicalSkillMaxPackageFileBytes()).toBe(
      DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES,
    );
  });
});
