import { describe, expect, it } from "vitest";

import type { Skill } from "@agentshub/shared/types";

import {
  parsePortableLogicalEnvelope,
  portableSkillManifestRows,
} from "../src/portable-logical-snapshot";

function skillRow(overrides: Partial<Skill> = {}): Skill {
  return {
    id: "skill-1",
    name: "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function envelopeWithSkills(skills: unknown[], skillFiles: unknown): string {
  return JSON.stringify({
    kind: "prompthub-export",
    exportedAt: "2026-12-02T00:00:00.000Z",
    scope: {
      prompts: true,
      folders: true,
      versions: false,
      images: false,
      videos: false,
      aiConfig: false,
      settings: false,
      rules: false,
      skills: true,
      mcp: false,
      plugins: false,
      agents: false,
    },
    payload: {
      version: 1,
      exportedAt: "2026-12-02T00:00:00.000Z",
      prompts: [],
      folders: [],
      versions: [],
      skills,
      skillFiles,
    },
  });
}

describe("portable skill manifest (DES-SKL-016)", () => {
  it("strips absolute host paths from library rows and keeps manifest fields", () => {
    const librarySkill = skillRow({
      id: "lib-1",
      library_root_id: "root-1",
      library_path: "collection/sub-skill",
      repo_kind: "git",
      repo_path: "collection",
      local_repo_path: "/Users/someone/git-projects/skills/collection/sub-skill",
      remote_head_commit: "abc123",
      git_status: '{"branch":"main","ahead":0,"behind":1,"dirtyCount":2}',
      library_state: "active",
    });
    const plainSkill = skillRow({
      id: "plain-1",
      local_repo_path: "/Users/someone/data/skills/writer",
    });

    const rows = portableSkillManifestRows([librarySkill, plainSkill]);

    const exportedLibrary = rows.find((row) => row.id === "lib-1");
    expect(exportedLibrary).toBeDefined();
    expect(exportedLibrary?.local_repo_path).toBeUndefined();
    expect(exportedLibrary?.library_path).toBe("collection/sub-skill");
    expect(exportedLibrary?.repo_kind).toBe("git");
    expect(exportedLibrary?.repo_path).toBe("collection");
    expect(exportedLibrary?.remote_head_commit).toBe("abc123");
    expect(exportedLibrary?.git_status).toBe(
      '{"branch":"main","ahead":0,"behind":1,"dirtyCount":2}',
    );

    // Non-library rows keep their existing export shape.
    const exportedPlain = rows.find((row) => row.id === "plain-1");
    expect(exportedPlain?.local_repo_path).toBe(
      "/Users/someone/data/skills/writer",
    );
  });

  it("treats a library_path-only row as a library row", () => {
    const rows = portableSkillManifestRows([
      skillRow({
        id: "lib-2",
        library_path: "solo",
        local_repo_path: "/Users/someone/skills/solo",
      }),
    ]);
    expect(rows[0]?.local_repo_path).toBeUndefined();
    expect(rows[0]?.library_path).toBe("solo");
  });

  it("does not mutate the input rows", () => {
    const librarySkill = skillRow({
      id: "lib-3",
      library_root_id: "root-1",
      library_path: "repo",
      local_repo_path: "/Users/someone/skills/repo",
    });
    portableSkillManifestRows([librarySkill]);
    expect(librarySkill.local_repo_path).toBe("/Users/someone/skills/repo");
  });

  it("accepts a manifest envelope whose library skills have empty skill files", () => {
    const parsed = parsePortableLogicalEnvelope(
      envelopeWithSkills(
        [
          skillRow({
            id: "lib-1",
            library_root_id: "root-1",
            library_path: "collection/sub-skill",
            repo_kind: "git",
            repo_path: "collection",
            remote_head_commit: "abc123",
            library_state: "active",
          }),
        ],
        { "lib-1": [] },
      ),
    );
    expect(parsed.payload.skills?.[0]).toMatchObject({
      id: "lib-1",
      library_path: "collection/sub-skill",
      repo_kind: "git",
      remote_head_commit: "abc123",
    });
    expect(parsed.payload.skillFiles).toEqual({ "lib-1": [] });
  });

  it.each([
    ["/Users/someone/skills/repo", "unix absolute path"],
    ["C:\\Users\\someone\\skills\\repo", "windows absolute path"],
  ])("rejects a library row embedding a local_repo_path %s", (value) => {
    expect(() =>
      parsePortableLogicalEnvelope(
        envelopeWithSkills(
          [
            skillRow({
              id: "lib-bad",
              library_root_id: "root-1",
              library_path: "repo",
              local_repo_path: value,
            }),
          ],
          {},
        ),
      ),
    ).toThrow(/absolute/);
  });

  it("still accepts non-library rows carrying local_repo_path (legacy exports)", () => {
    const parsed = parsePortableLogicalEnvelope(
      envelopeWithSkills(
        [skillRow({ id: "plain-2", local_repo_path: "/data/skills/writer" })],
        {},
      ),
    );
    expect(parsed.payload.skills?.[0]?.local_repo_path).toBe(
      "/data/skills/writer",
    );
  });
});
