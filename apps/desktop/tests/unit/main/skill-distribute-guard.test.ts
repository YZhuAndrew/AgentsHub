import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase, SkillLibraryDB } from "@agentshub/db";
import { CanonicalSkillDB } from "@agentshub/core";
import { computeSkillPackageFingerprintV1Sync } from "@agentshub/shared/utils/skill-source-update";

import { readLocalRepoFileBuffersByPath } from "../../../src/main/services/skill-installer-repo";
import type {
  Skill,
  SkillSafetyFinding,
  SkillSafetyPreflightReport,
} from "@agentshub/shared/types";

import {
  assertDistributable,
  setSkillLibraryDbAccessor,
} from "../../../src/main/services/skill-distribute-guard";

function makeReport(
  overrides: Partial<SkillSafetyPreflightReport>,
): SkillSafetyPreflightReport {
  return {
    level: "safe",
    summary: "no findings",
    findings: [],
    recommendedAction: "allow",
    scannedAt: 1_000,
    checkedFileCount: 1,
    ...overrides,
  };
}

function finding(code: string): SkillSafetyFinding {
  return { code, severity: "high", message: code, filePath: "SKILL.md", line: 1 };
}

const SKILL_ID = "55555555-5555-4555-8555-555555555555";

function makeSkill(overrides: Partial<Skill>): Skill {
  return {
    id: SKILL_ID,
    name: "guarded",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    description: "",
    content: "# guarded\n",
    ...overrides,
  } as Skill;
}

describe("assertDistributable", () => {
  let root: string;
  let rawDb: Database.Database;
  let skillDb: CanonicalSkillDB;
  let repoPath: string;
  let fingerprint: string;

  beforeEach(async () => {
    closeDatabase();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-distribute-guard-"));
    repoPath = path.join(root, "skill-dir");
    fs.mkdirSync(repoPath, { recursive: true });
    fs.writeFileSync(path.join(repoPath, "SKILL.md"), "# guarded\n");
    fingerprint = computeSkillPackageFingerprintV1Sync(
      await readLocalRepoFileBuffersByPath(repoPath),
    ).fingerprint;
    rawDb = initDatabase(path.join(root, "prompthub.db"));
    setSkillLibraryDbAccessor(() => rawDb);
    skillDb = new CanonicalSkillDB(rawDb);
  });

  afterEach(() => {
    setSkillLibraryDbAccessor(null);
    closeDatabase();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function seedLibraryRow(): void {
    const libraryDb = new SkillLibraryDB(rawDb);
    libraryDb.insertLibraryRow({
      id: SKILL_ID,
      name: "guarded",
      library_root_id: "lib_g",
      library_path: "skill-dir",
      library_state: "active",
      local_repo_path: repoPath,
    });
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_g", path: root, addedAt: "" }]),
      );
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
  }

  function approvedList(): string[] {
    const row = rawDb
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get("skillDistributionApprovedFingerprints") as
      | { value: string }
      | undefined;
    return row ? (JSON.parse(row.value) as string[]) : [];
  }

  it("allows a clean unscanned skill after preflight and persists the report", async () => {
    seedLibraryRow();
    const preflight = vi.fn().mockResolvedValue(makeReport({}));
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      undefined,
      { preflight },
    );
    expect(result.action).toBe("allow");
    expect(result.fingerprint).toBe(fingerprint);
    expect(preflight).toHaveBeenCalledTimes(1);
    // The report is persisted so later distributions skip the rescan
    // decision on unchanged content.
    const persisted = skillDb.getById(SKILL_ID)?.safetyReport;
    expect(persisted?.level).toBe("safe");
    expect(persisted?.scanMethod).toBe("preflight");
  });

  it("blocks a skill whose persisted level is blocked without running preflight", async () => {
    seedLibraryRow();
    const preflight = vi.fn();
    const result = await assertDistributable(
      skillDb,
      makeSkill({
        safetyReport: makeReport({
          level: "blocked",
          recommendedAction: "block",
          summary: "private key",
          findings: [finding("credential.private-key")],
        }),
      }),
      repoPath,
      { fingerprint },
      { preflight },
    );
    expect(result.action).toBe("block");
    expect(preflight).not.toHaveBeenCalled();
  });

  it("blocks when the fresh preflight reports block", async () => {
    seedLibraryRow();
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "blocked",
        recommendedAction: "block",
        summary: "credential",
        findings: [finding("credential.token")],
      }),
    );
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      { fingerprint },
      { preflight },
    );
    expect(result.action).toBe("block");
    if (result.action === "block") {
      expect(result.findings.some((f) => f.code === "credential.token")).toBe(
        true,
      );
    }
  });

  it("requires review for high-risk content without any approval", async () => {
    seedLibraryRow();
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "high-risk",
        recommendedAction: "review",
        summary: "obfuscated script",
        findings: [finding("script.obfuscated")],
      }),
    );
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      undefined,
      { preflight },
    );
    expect(result).toMatchObject({
      action: "review",
      fingerprint,
      reason: "unapproved",
    });
    if (result.action === "review") {
      expect(
        result.findings.some((f) => f.code === "script.obfuscated"),
      ).toBe(true);
    }
  });

  it("allows high-risk content when the fingerprint is in the approved list", async () => {
    seedLibraryRow();
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillDistributionApprovedFingerprints",
        JSON.stringify([fingerprint]),
      );
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "high-risk",
        recommendedAction: "review",
        findings: [finding("script.obfuscated")],
      }),
    );
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      undefined,
      { preflight },
    );
    expect(result.action).toBe("allow");
  });

  it("accepts a transient approval bound to the current fingerprint", async () => {
    seedLibraryRow();
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "high-risk",
        recommendedAction: "review",
      }),
    );
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      { fingerprint },
      { preflight },
    );
    expect(result.action).toBe("allow");
    // Transient approval must NOT be persisted for future distributions.
    expect(approvedList()).toEqual([]);
  });

  it("invalidates a persisted approval when the content fingerprint changes", async () => {
    seedLibraryRow();
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillDistributionApprovedFingerprints",
        JSON.stringify(["stale-fingerprint"]),
      );
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "high-risk",
        recommendedAction: "review",
      }),
    );
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      undefined,
      { preflight },
    );
    expect(result).toMatchObject({
      action: "review",
      reason: "approval-stale",
      fingerprint,
    });
  });

  it("allows review-level content when the caller asserts a trusted source", async () => {
    seedLibraryRow();
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "warn",
        recommendedAction: "review",
      }),
    );
    const result = await assertDistributable(
      skillDb,
      makeSkill({}),
      repoPath,
      { trustedSource: true },
      { preflight },
    );
    expect(result.action).toBe("allow");
  });

  it("never allows blocked content through trusted source or approval", async () => {
    seedLibraryRow();
    const preflight = vi.fn().mockResolvedValue(
      makeReport({
        level: "blocked",
        recommendedAction: "block",
      }),
    );
    for (const approval of [{ trustedSource: true }, { fingerprint }]) {
      const result = await assertDistributable(
        skillDb,
        makeSkill({}),
        repoPath,
        approval,
        { preflight },
      );
      expect(result.action).toBe("block");
    }
  });
});
