import { describe, expect, it } from "vitest";

import type { Skill, SkillStoreSource } from "@agentshub/shared/types";

import {
  deriveGitHubRepoMeta,
  isGitHubStoreSource,
  isLikelyLocalSource,
  isSkillBoundToGitStoreSource,
  isSupportedGitRepoSource,
  listGitHubStoreSources,
  normalizeGitStoreSourceInput,
  normalizeLocalSourcePath,
  normalizeSourceUrlForMatch,
  validateMarketplaceStoreDocument,
  validateStoreSourceInput,
} from "../../../src/renderer/services/skill-store-source";

function makeSource(
  overrides: Partial<SkillStoreSource> & Pick<SkillStoreSource, "id" | "url">,
): SkillStoreSource {
  return {
    name: overrides.id,
    type: "git-repo",
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

function makeSkill(overrides: Partial<Skill> & { id: string }): Skill {
  return {
    name: overrides.id,
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

describe("skill-store-source", () => {
  it("accepts local directory paths for local-dir and git-repo sources", () => {
    expect(validateStoreSourceInput("~/Projects/skills", "local-dir")).toBe(
      "~/Projects/skills",
    );
    expect(validateStoreSourceInput("~/Projects/skills", "git-repo")).toBe(
      "~/Projects/skills",
    );
  });

  it("keeps HTTP catalogs blocked unless the owning product explicitly allows LAN sources", () => {
    expect(() =>
      validateStoreSourceInput(
        "http://192.168.1.20/catalog.json",
        "marketplace-json",
      ),
    ).toThrow("STORE_SOURCE_HTTPS_REQUIRED");
    expect(
      validateStoreSourceInput(
        "http://192.168.1.20/catalog.json",
        "marketplace-json",
        { allowInsecureHttp: true },
      ),
    ).toBe("http://192.168.1.20/catalog.json");
  });

  it("normalizes file URLs into local filesystem paths", () => {
    expect(normalizeLocalSourcePath("file:///Users/demo/skills")).toBe(
      "/Users/demo/skills",
    );
  });

  it("accepts hosted and self-hosted git repo URLs plus local paths", () => {
    expect(
      isSupportedGitRepoSource("https://github.com/anthropics/skills"),
    ).toBe(true);
    expect(
      isSupportedGitRepoSource("https://gitea.example.com/icelemon/skills"),
    ).toBe(true);
    expect(
      isSupportedGitRepoSource("git@gitea.example.com:icelemon/skills.git"),
    ).toBe(true);
    expect(isSupportedGitRepoSource("~/Projects/my-skill-repo")).toBe(true);
    expect(isLikelyLocalSource("file:///Users/demo/skills")).toBe(true);
    expect(isSupportedGitRepoSource("https://gitlab.com/demo/skills")).toBe(
      true,
    );
  });

  it("normalizes github tree urls into structured git source fields", () => {
    expect(
      normalizeGitStoreSourceInput(
        "https://github.com/openai/skills/tree/main/skills/.curated",
      ),
    ).toEqual({
      url: "https://github.com/openai/skills",
      branch: "main",
      directory: "skills/.curated",
    });
  });

  it("lets explicit branch and directory override parsed tree url values", () => {
    expect(
      normalizeGitStoreSourceInput(
        "https://github.com/openai/skills/tree/main/skills/.curated",
        "release",
        "skills/custom",
      ),
    ).toEqual({
      url: "https://github.com/openai/skills",
      branch: "release",
      directory: "skills/custom",
    });
  });

  it("accepts marketplace JSON documents with direct skills", () => {
    expect(
      validateMarketplaceStoreDocument(
        JSON.stringify({
          skills: [
            {
              name: "Docs Helper",
              content_url: "https://example.com/docs-helper/SKILL.md",
            },
          ],
        }),
      ),
    ).toEqual({ referenceCount: 0, skillCount: 1 });
  });

  it("accepts marketplace JSON documents with nested registry references", () => {
    expect(
      validateMarketplaceStoreDocument(
        JSON.stringify({
          sources: ["https://example.com/child-store.json"],
        }),
      ),
    ).toEqual({ referenceCount: 1, skillCount: 0 });
  });

  it("rejects empty marketplace JSON documents", () => {
    expect(() =>
      validateMarketplaceStoreDocument(
        JSON.stringify({
          total: 0,
          skills: [],
        }),
      ),
    ).toThrow("MARKETPLACE_STORE_EMPTY");
  });

  it("rejects malformed marketplace JSON responses", () => {
    expect(() =>
      validateMarketplaceStoreDocument("<html>not json</html>"),
    ).toThrow("MARKETPLACE_STORE_INVALID_JSON");
  });
});

describe("deriveGitHubRepoMeta", () => {
  it("derives owner/repo display metadata from a plain repository URL", () => {
    expect(deriveGitHubRepoMeta("https://github.com/anthropics/skills")).toEqual(
      {
        owner: "anthropics",
        repo: "skills",
        displayName: "anthropics/skills",
        repositoryUrl: "https://github.com/anthropics/skills",
        branch: undefined,
        directory: undefined,
      },
    );
  });

  it("derives branch and directory from a /tree deep link", () => {
    expect(
      deriveGitHubRepoMeta(
        "https://github.com/openai/skills/tree/main/skills/.curated",
      ),
    ).toEqual({
      owner: "openai",
      repo: "skills",
      displayName: "openai/skills",
      repositoryUrl: "https://github.com/openai/skills",
      branch: "main",
      directory: "skills/.curated",
    });
  });

  it("strips trailing slashes and .git suffixes", () => {
    expect(deriveGitHubRepoMeta("https://github.com/o/r.git/")).toMatchObject({
      owner: "o",
      repo: "r",
      displayName: "o/r",
    });
  });

  it("accepts SSH URLs for github.com without tree info", () => {
    expect(deriveGitHubRepoMeta("git@github.com:o/r.git")).toMatchObject({
      owner: "o",
      repo: "r",
      displayName: "o/r",
      branch: undefined,
      directory: undefined,
    });
  });

  it("rejects non-GitHub hosts, non-repo URLs, and malformed inputs", () => {
    expect(() =>
      deriveGitHubRepoMeta("https://gitea.example.com/o/r"),
    ).toThrow("INVALID_GITHUB_REPO_URL");
    expect(() => deriveGitHubRepoMeta("https://github.com/only-owner")).toThrow(
      "INVALID_GITHUB_REPO_URL",
    );
    expect(() => deriveGitHubRepoMeta("not a url")).toThrow(
      "INVALID_GITHUB_REPO_URL",
    );
    expect(() => deriveGitHubRepoMeta("")).toThrow("INVALID_GITHUB_REPO_URL");
  });
});

describe("GitHub store source selection", () => {
  it("detects GitHub git-repo sources and rejects other types and hosts", () => {
    expect(
      isGitHubStoreSource(
        makeSource({ id: "a", url: "https://github.com/o/r" }),
      ),
    ).toBe(true);
    expect(
      isGitHubStoreSource(
        makeSource({ id: "b", url: "https://gitea.example.com/o/r" }),
      ),
    ).toBe(false);
    expect(
      isGitHubStoreSource(
        makeSource({
          id: "c",
          type: "marketplace-json",
          url: "https://github.com/o/r",
        }),
      ),
    ).toBe(false);
    expect(
      isGitHubStoreSource(
        makeSource({ id: "d", type: "local-dir", url: "/tmp/skills" }),
      ),
    ).toBe(false);
  });

  it("lists only enabled and disabled GitHub sources in stable order", () => {
    const sources = [
      makeSource({ id: "gitea", url: "https://gitea.example.com/o/r" }),
      makeSource({ id: "second", url: "https://github.com/o/second", order: 2 }),
      makeSource({ id: "json", type: "marketplace-json", url: "https://x.com/a.json" }),
      makeSource({ id: "first", url: "git@github.com:o/first.git", order: 1 }),
    ];
    expect(listGitHubStoreSources(sources).map((source) => source.id)).toEqual([
      "first",
      "second",
    ]);
  });
});

describe("isSkillBoundToGitStoreSource", () => {
  const source = makeSource({
    id: "repo",
    url: "https://github.com/o/r",
  });

  it("matches skills by normalized host/owner/repo regardless of tree path", () => {
    const skill = makeSkill({
      id: "s1",
      source_url: "https://github.com/o/r/tree/main/skills/foo",
      source_branch: "main",
      source_directory: "skills/foo",
    });
    expect(isSkillBoundToGitStoreSource(skill, source)).toBe(true);
  });

  it("matches case-insensitively and strips trailing slashes", () => {
    const skill = makeSkill({
      id: "s1",
      source_url: "https://GitHub.com/O/R/tree/main",
    });
    expect(isSkillBoundToGitStoreSource(skill, source)).toBe(true);
    expect(normalizeSourceUrlForMatch("https://GitHub.com/O/R/")).toBe(
      "https://github.com/o/r",
    );
  });

  it("rejects skills from other repos, hosts, or without a source", () => {
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({ id: "s2", source_url: "https://github.com/o/other" }),
        source,
      ),
    ).toBe(false);
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({ id: "s3", source_url: "https://gitlab.com/o/r" }),
        source,
      ),
    ).toBe(false);
    expect(
      isSkillBoundToGitStoreSource(makeSkill({ id: "s4" }), source),
    ).toBe(false);
  });

  it("constrains matches to the source branch when one is configured", () => {
    const pinned = makeSource({
      id: "pinned",
      url: "https://github.com/o/r",
      branch: "main",
    });
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({
          id: "s1",
          source_url: "https://github.com/o/r/tree/main",
          source_branch: "main",
        }),
        pinned,
      ),
    ).toBe(true);
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({
          id: "s2",
          source_url: "https://github.com/o/r/tree/dev",
          source_branch: "dev",
        }),
        pinned,
      ),
    ).toBe(false);
  });

  it("constrains matches to the source directory subtree when configured", () => {
    const scoped = makeSource({
      id: "scoped",
      url: "https://github.com/o/r",
      directory: "skills",
    });
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({
          id: "s1",
          source_url: "https://github.com/o/r/tree/main/skills/foo",
          source_directory: "skills/foo",
        }),
        scoped,
      ),
    ).toBe(true);
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({
          id: "s2",
          source_url: "https://github.com/o/r/tree/main/docs",
          source_directory: "docs",
        }),
        scoped,
      ),
    ).toBe(false);
    expect(
      isSkillBoundToGitStoreSource(
        makeSkill({
          id: "s3",
          source_url: "https://github.com/o/r/tree/main",
        }),
        scoped,
      ),
    ).toBe(false);
  });
});
