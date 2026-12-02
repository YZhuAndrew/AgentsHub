import { describe, expect, it } from "vitest";

import {
  buildLibraryGitBadgeMap,
  deriveLibraryGitBadgeKind,
  getLibraryGitBadgeKind,
  isLibraryGitSkill,
  parsePersistedGitStatus,
  type LibraryGitStateSnapshot,
} from "../../../src/renderer/services/skill-library-git-update";
import { createSkillFixture } from "../../fixtures/skills";

describe("isLibraryGitSkill", () => {
  it("is true only for library-bound git checkouts", () => {
    const gitSkill = createSkillFixture({
      id: "git-1",
      library_root_id: "root-1",
      repo_kind: "git",
    });
    const plainSkill = createSkillFixture({
      id: "plain-1",
      library_root_id: "root-1",
      repo_kind: "directory",
    });
    const legacySkill = createSkillFixture({ id: "legacy-1" });
    expect(isLibraryGitSkill(gitSkill)).toBe(true);
    expect(isLibraryGitSkill(plainSkill)).toBe(false);
    expect(isLibraryGitSkill(legacySkill)).toBe(false);
  });
});

describe("deriveLibraryGitBadgeKind", () => {
  const base: LibraryGitStateSnapshot = {
    branch: "main",
    ahead: 0,
    behind: 0,
    dirtyCount: 0,
  };

  it("maps diverged to the merge-required badge", () => {
    expect(
      deriveLibraryGitBadgeKind({ ...base, ahead: 2, behind: 3 }),
    ).toBe("conflict");
  });

  it("maps a dirty tree to the local-modified badge", () => {
    expect(deriveLibraryGitBadgeKind({ ...base, dirtyCount: 1 })).toBe(
      "local-modified",
    );
  });

  it("maps behind-only to update-available", () => {
    expect(deriveLibraryGitBadgeKind({ ...base, behind: 2 })).toBe(
      "update-available",
    );
  });

  it("returns null for a clean synced checkout", () => {
    expect(deriveLibraryGitBadgeKind(base)).toBeNull();
  });
});

describe("parsePersistedGitStatus", () => {
  it("reads the persisted git_status JSON column", () => {
    expect(
      parsePersistedGitStatus(
        JSON.stringify({ branch: "main", ahead: 0, behind: 4, dirtyCount: 2 }),
      ),
    ).toMatchObject({ behind: 4, dirtyCount: 2 });
  });

  it("returns null for missing or malformed payloads", () => {
    expect(parsePersistedGitStatus(undefined)).toBeNull();
    expect(parsePersistedGitStatus("not-json")).toBeNull();
    expect(parsePersistedGitStatus('{"branch":"main"}')).toBeNull();
  });
});

describe("getLibraryGitBadgeKind / buildLibraryGitBadgeMap", () => {
  const routedStatuses = {
    "skill-routed": "update-available",
    "skill-routed-conflict": "conflict",
    "skill-routed-clean": "up-to-date",
  };

  it("prefers the routed check status over the persisted column", () => {
    const skill = createSkillFixture({
      id: "skill-routed",
      library_root_id: "root-1",
      repo_kind: "git",
      git_status: JSON.stringify({
        branch: "main",
        ahead: 0,
        behind: 0,
        dirtyCount: 0,
      }),
    });
    expect(getLibraryGitBadgeKind(skill, routedStatuses[skill.id])).toBe(
      "update-available",
    );
  });

  it("falls back to the persisted git_status column", () => {
    const skill = createSkillFixture({
      id: "skill-persisted",
      library_root_id: "root-1",
      repo_kind: "git",
      git_status: JSON.stringify({
        branch: "main",
        ahead: 0,
        behind: 0,
        dirtyCount: 1,
      }),
    });
    expect(getLibraryGitBadgeKind(skill)).toBe("local-modified");
  });

  it("never badges missing or unavailable library rows", () => {
    const missing = createSkillFixture({
      id: "skill-missing",
      library_root_id: "root-1",
      repo_kind: "git",
      library_state: "missing",
      git_status: JSON.stringify({
        branch: "main",
        ahead: 0,
        behind: 5,
        dirtyCount: 0,
      }),
    });
    expect(getLibraryGitBadgeKind(missing, "update-available")).toBeNull();
  });

  it("builds the badge map for library git skills only", () => {
    const gitSkill = createSkillFixture({
      id: "skill-routed-conflict",
      library_root_id: "root-1",
      repo_kind: "git",
    });
    const plainSkill = createSkillFixture({
      id: "skill-plain",
      library_root_id: "root-1",
      repo_kind: "directory",
      git_status: JSON.stringify({
        branch: "main",
        ahead: 0,
        behind: 1,
        dirtyCount: 0,
      }),
    });
    const map = buildLibraryGitBadgeMap(
      [gitSkill, plainSkill],
      routedStatuses,
    );
    expect(map.get(gitSkill.id)).toBe("conflict");
    expect(map.has(plainSkill.id)).toBe(false);
  });
});
