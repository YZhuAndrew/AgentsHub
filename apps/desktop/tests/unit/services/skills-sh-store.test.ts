import { describe, expect, it } from "vitest";

import {
  SKILLS_SH_BASE_URL,
  filterSkillsShLeaderboardEntries,
  getSkillsShIndexUrl,
  mergeSkillsShSearchResults,
  normalizeSkillsShFilterKey,
  parseSkillsShCatalogPaths,
  parseSkillsShDetail,
  parseSkillsShJsonLd,
  parseSkillsShLeaderboard,
  parseSkillsShSitemapIndex,
  parseSkillsShTotalCount,
} from "../../../src/renderer/services/skills-sh-store";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";

describe("skills-sh-store", () => {
  it("maps skills.sh source-specific filters to official browse URLs", () => {
    expect(getSkillsShIndexUrl("all")).toBe("https://skills.sh");
    expect(getSkillsShIndexUrl("official")).toBe("https://skills.sh/official");
    expect(getSkillsShIndexUrl("audits")).toBe("https://skills.sh/audits");
    expect(getSkillsShIndexUrl("trending")).toBe("https://skills.sh/trending");
    expect(getSkillsShIndexUrl("hot")).toBe("https://skills.sh/hot");
    expect(getSkillsShIndexUrl("topic:react")).toBe(
      "https://skills.sh/topic/react",
    );
    expect(getSkillsShIndexUrl("topic:design")).toBe(
      "https://skills.sh/topic/design",
    );
    expect(getSkillsShIndexUrl("office")).toBe("https://skills.sh");
    expect(normalizeSkillsShFilterKey("topic:testing")).toBe("topic:testing");
    expect(normalizeSkillsShFilterKey("dev")).toBe("all");
  });

  it("parses leaderboard cards into unique detail entries", () => {
    const html = `
      <main>
        <a href="/vercel-labs/skills/find-skills">
          <span>1</span>
          <span>find-skills</span>
          <span>vercel-labs/skills</span>
          <span>774.9K</span>
        </a>
        <a href="/openai/codex/api-design-review">
          <span>2</span>
          <span>api-design-review</span>
          <span>openai/codex</span>
          <span>193.2K</span>
        </a>
        <a href="/vercel-labs/skills/find-skills">
          <span>1</span>
          <span>find-skills</span>
          <span>vercel-labs/skills</span>
          <span>774.9K</span>
        </a>
      </main>
    `;

    expect(parseSkillsShLeaderboard(html, { limit: 10 })).toEqual([
      expect.objectContaining({
        owner: "vercel-labs",
        repo: "skills",
        skillName: "find-skills",
        weeklyInstalls: "774.9K",
      }),
      expect.objectContaining({
        owner: "openai",
        repo: "codex",
        skillName: "api-design-review",
        weeklyInstalls: "193.2K",
      }),
    ]);
  });

  it("parses plain skills.sh links even when the card text is not rendered in the anchor", () => {
    const html = `
      <main>
        <a href="/agentspace-so/runcomfy-agent-skills/ai-image-generation"></a>
        <a href="/anthropics/skills/frontend-design"></a>
        <a href="/agent/claude-code"></a>
      </main>
    `;

    expect(parseSkillsShLeaderboard(html, { limit: 10 })).toEqual([
      expect.objectContaining({
        owner: "agentspace-so",
        repo: "runcomfy-agent-skills",
        skillName: "ai-image-generation",
      }),
      expect.objectContaining({
        owner: "anthropics",
        repo: "skills",
        skillName: "frontend-design",
      }),
    ]);
  });

  it("parses the total skill count from skills.sh Next payloads", () => {
    expect(parseSkillsShTotalCount('{"totalSkills":9603}')).toBe(9603);
    expect(parseSkillsShTotalCount('\\"totalSkills\\":9603')).toBe(9603);
  });

  it("treats missing skills.sh index HTML as an empty result instead of throwing", () => {
    expect(parseSkillsShTotalCount(undefined)).toBeUndefined();
    expect(parseSkillsShLeaderboard(undefined, { limit: 10 })).toEqual([]);
  });

  it("parses skills from the embedded skills.sh Next data index", () => {
    const html = `
      <script>
        self.__next_f.push([1, '\\"source\\":\\"github/awesome-copilot\\",\\"skillId\\":\\"gh-cli\\",\\"name\\":\\"gh-cli\\"']);
        self.__next_f.push([1, '"source":"firecrawl/cli","skillId":"firecrawl-parse","name":"firecrawl-parse"']);
      </script>
    `;

    expect(parseSkillsShLeaderboard(html, { limit: 10 })).toEqual([
      expect.objectContaining({
        owner: "github",
        repo: "awesome-copilot",
        skillName: "gh-cli",
        detailPath: "/github/awesome-copilot/gh-cli",
      }),
      expect.objectContaining({
        owner: "firecrawl",
        repo: "cli",
        skillName: "firecrawl-parse",
        detailPath: "/firecrawl/cli/firecrawl-parse",
      }),
    ]);
  });

  it("filters the skills.sh lightweight index before fetching details", () => {
    const entries = parseSkillsShLeaderboard(
      `
        <a href="/github/awesome-copilot/gh-cli"></a>
        <a href="/firecrawl/cli/firecrawl-parse"></a>
      `,
      { limit: 10 },
    );

    expect(
      filterSkillsShLeaderboardEntries(entries, "awesome copilot"),
    ).toEqual([expect.objectContaining({ skillName: "gh-cli" })]);
    expect(
      filterSkillsShLeaderboardEntries(entries, "firecrawl parse"),
    ).toEqual([expect.objectContaining({ skillName: "firecrawl-parse" })]);
  });

  it("maps detail page content into a registry skill", () => {
    const html = `
      <article>
        <h1>find-skills</h1>
        <h2>Summary</h2>
        <p>Use this skill whenever the user asks how to find or discover skills.</p>
        <h2>SKILL.md</h2>
        <pre><code>---
name: find-skills
description: Discover relevant skills and recommend the best next step.
tags: [search, discovery]
---

# Finding Skills

Use this skill to look up the right capability for a task.
        </code></pre>
        <h2>Weekly Installs</h2>
        <p>774.9K</p>
        <h2>Repository</h2>
        <p>vercel-labs/skills</p>
        <h2>GitHub Stars</h2>
        <p>8.3K</p>
        <h2>Installed on</h2>
        <p>opencode 689.9K</p>
        <p>codex 79.4K</p>
        <p>claude 5.7K</p>
        <h2>Security audits</h2>
        <p>No auditors found</p>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "vercel-labs",
      repo: "skills",
      skillName: "find-skills",
      detailPath: "/vercel-labs/skills/find-skills",
      detailUrl: "https://skills.sh/vercel-labs/skills/find-skills",
      weeklyInstalls: "774.9K",
    });

    expect(skill).toEqual(
      expect.objectContaining({
        slug: "vercel-labs-skills-find-skills",
        name: "find-skills",
        install_name: "find-skills",
        source_id: buildSkillSourceId({
          sourceType: "skills-sh",
          sourceUrl: "https://skills.sh",
          skillPath: "/vercel-labs/skills/find-skills",
        }),
        source_label: "skills.sh",
        description:
          "Use this skill whenever the user asks how to find or discover skills.",
        category: "general",
        source_url: "https://github.com/vercel-labs/skills",
        store_url: "https://skills.sh/vercel-labs/skills/find-skills",
        weekly_installs: "774.9K",
        github_stars: "8.3K",
        compatibility: ["opencode", "codex", "claude"],
        tags: ["search", "discovery"],
        installed_on: ["opencode", "codex", "claude"],
        security_audits: ["No auditors found"],
      }),
    );
    expect(skill?.content).toContain("# Finding Skills");
    expect(skill).not.toHaveProperty("source_directory");
    expect(skill).not.toHaveProperty("canonical_skill_path");
  });

  it("preserves YAML indentation when parsing SKILL.md block values", () => {
    const html = `
      <article>
        <h2>SKILL.md</h2>
        <pre><code>---
name: release-helper
description: |-
  First line.
  Second line.
tags:
  - release
  - docs
---

# Release Helper
        </code></pre>
        <h2>Repository</h2>
        <p>example/skills</p>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "example",
      repo: "skills",
      skillName: "release-helper",
      detailPath: "/example/skills/release-helper",
      detailUrl: "https://skills.sh/example/skills/release-helper",
    });

    expect(skill).toMatchObject({
      name: "release-helper",
      description: "First line.\nSecond line.",
      tags: ["release", "docs"],
    });
  });

  it("does not guess a skills/<name> package directory for non-standard skills.sh repos", () => {
    const html = `
      <article>
        <h2>Summary</h2>
        <p>React best practices for Vercel projects.</p>
        <h2>SKILL.md</h2>
        <pre><code>---
name: vercel-react-best-practices
description: Review React apps against Vercel guidance.
---

# React Best Practices
        </code></pre>
        <h2>Repository</h2>
        <p>vercel-labs/agent-skills</p>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "vercel-labs",
      repo: "agent-skills",
      skillName: "vercel-react-best-practices",
      detailPath: "/vercel-labs/agent-skills/vercel-react-best-practices",
      detailUrl:
        "https://skills.sh/vercel-labs/agent-skills/vercel-react-best-practices",
    });

    expect(skill).toEqual(
      expect.objectContaining({
        source_url: "https://github.com/vercel-labs/agent-skills",
      }),
    );
    expect(skill).not.toHaveProperty("source_directory");
    expect(skill).not.toHaveProperty("canonical_skill_path");
  });

  it("does not guess a flat package directory for skills.sh repos with category folders", () => {
    const html = `
      <article>
        <h2>Summary</h2>
        <p>Relentless interviewing that sharpens a plan.</p>
        <h2>SKILL.md</h2>
        <pre><code>---
name: grill-me
description: A relentless interview to sharpen a plan or design.
---

Run a grilling session.
        </code></pre>
        <h2>Repository</h2>
        <p>mattpocock/skills</p>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "mattpocock",
      repo: "skills",
      skillName: "grill-me",
      detailPath: "/mattpocock/skills/grill-me",
      detailUrl: "https://skills.sh/mattpocock/skills/grill-me",
    });

    expect(skill).toEqual(
      expect.objectContaining({
        source_url: "https://github.com/mattpocock/skills",
      }),
    );
    expect(skill).not.toHaveProperty("source_directory");
    expect(skill).not.toHaveProperty("canonical_skill_path");
  });

  it("rejects a visually truncated repository label and uses the canonical index repository", () => {
    const html = `
      <article>
        <h2>SKILL.md</h2>
        <pre><code>---
name: image-to-video
description: Route image-to-video models.
---

# Image to Video</code></pre>
        <h2>Repository</h2>
        <p>agentspace-so/r…t-skills</p>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "agentspace-so",
      repo: "runcomfy-agent-skills",
      skillName: "image-to-video",
      detailPath: "/agentspace-so/runcomfy-agent-skills/image-to-video",
      detailUrl:
        "https://skills.sh/agentspace-so/runcomfy-agent-skills/image-to-video",
    });

    expect(skill?.source_url).toBe(
      "https://github.com/agentspace-so/runcomfy-agent-skills",
    );
  });

  it("does not infer a fake category for skills.sh entries without native category metadata", () => {
    const html = `
      <article>
        <h2>Summary</h2>
        <p>Review web API code and suggest improvements.</p>
        <h2>SKILL.md</h2>
        <pre><code># API Reviewer</code></pre>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "demo",
      repo: "skills",
      skillName: "api-reviewer",
      detailPath: "/demo/skills/api-reviewer",
      detailUrl: "https://skills.sh/demo/skills/api-reviewer",
    });

    expect(skill?.category).toBe("general");
  });

  it("generates distinct source ids for different skills with the same display name", () => {
    const html = `
      <article>
        <h2>SKILL.md</h2>
        <pre><code>---
name: writer
description: Writer helper.
---

# Writer
        </code></pre>
      </article>
    `;

    const first = parseSkillsShDetail(html, {
      owner: "alpha",
      repo: "skills",
      skillName: "writer",
      detailPath: "/alpha/skills/writer",
      detailUrl: "https://skills.sh/alpha/skills/writer",
    });
    const second = parseSkillsShDetail(html, {
      owner: "beta",
      repo: "skills",
      skillName: "writer",
      detailPath: "/beta/skills/writer",
      detailUrl: "https://skills.sh/beta/skills/writer",
    });

    expect(first?.name).toBe("writer");
    expect(second?.name).toBe("writer");
    expect(first?.source_id).toBeDefined();
    expect(second?.source_id).toBeDefined();
    expect(first?.source_id).not.toBe(second?.source_id);
  });

  it("falls back to the default compatibility list when Installed on is absent", () => {
    const html = `
      <article>
        <h1>find-skills</h1>
        <h2>Summary</h2>
        <p>Use this skill whenever the user asks how to find or discover skills.</p>
        <h2>SKILL.md</h2>
        <pre><code>---
name: find-skills
description: Discover relevant skills and recommend the best next step.
tags: [search, discovery]
---

# Finding Skills
        </code></pre>
      </article>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "vercel-labs",
      repo: "skills",
      skillName: "find-skills",
      detailPath: "/vercel-labs/skills/find-skills",
      detailUrl: "https://skills.sh/vercel-labs/skills/find-skills",
    });

    expect(skill?.compatibility).toEqual([
      "claude",
      "codex",
      "cursor",
      "opencode",
      "zcode",
      "antigravity",
    ]);
  });

  it("ignores missing skills.sh detail HTML instead of throwing", () => {
    expect(
      parseSkillsShDetail(undefined, {
        owner: "demo",
        repo: "skills",
        skillName: "missing-detail",
        detailPath: "/demo/skills/missing-detail",
        detailUrl: "https://skills.sh/demo/skills/missing-detail",
      }),
    ).toBeNull();
  });

  it("falls back to the meta description when the Summary section is absent", () => {
    const html = `
      <head>
        <meta name="description" content="Animate any still image &#x27;on demand&#x27; &amp; stay fast." />
      </head>
      <body><h2>Weekly Installs</h2><p>17.4K</p></body>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "genmedia-labs",
      repo: "skills",
      skillName: "image-to-video",
      detailPath: "/genmedia-labs/skills/image-to-video",
      detailUrl: "https://skills.sh/genmedia-labs/skills/image-to-video",
    });

    expect(skill?.description).toBe(
      "Animate any still image 'on demand' & stay fast.",
    );
  });

  it("uses og:description when the meta name description is absent", () => {
    const html = `
      <head>
        <meta property="og:description" content="Second-choice description." />
      </head>
      <body></body>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "demo",
      repo: "skills",
      skillName: "og-only",
      detailPath: "/demo/skills/og-only",
      detailUrl: "https://skills.sh/demo/skills/og-only",
    });

    expect(skill?.description).toBe("Second-choice description.");
  });

  it("prefers the Summary section over the meta description", () => {
    const html = `
      <head>
        <meta name="description" content="Meta summary." />
      </head>
      <body>
        <h2>Summary</h2>
        <p>Section summary wins.</p>
      </body>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "demo",
      repo: "skills",
      skillName: "both",
      detailPath: "/demo/skills/both",
      detailUrl: "https://skills.sh/demo/skills/both",
    });

    expect(skill?.description).toBe("Section summary wins.");
  });

  it("parses the sitemap index into skills sitemap URLs only", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>https://www.skills.sh/sitemap-misc.xml</loc></sitemap>
        <sitemap><loc>https://www.skills.sh/sitemap-owners.xml</loc></sitemap>
        <sitemap><loc>https://www.skills.sh/sitemap-skills-1.xml</loc></sitemap>
        <sitemap><loc>https://www.skills.sh/sitemap-skills-2.xml</loc></sitemap>
      </sitemapindex>`;

    expect(parseSkillsShSitemapIndex(xml)).toEqual([
      "https://www.skills.sh/sitemap-skills-1.xml",
      "https://www.skills.sh/sitemap-skills-2.xml",
    ]);
    expect(parseSkillsShSitemapIndex("not xml")).toEqual([]);
  });

  it("parses catalog paths into detail entries and skips non-skill pages", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://www.skills.sh/vercel-labs/skills/find-skills</loc></url>
        <url><loc>https://www.skills.sh/site/open.feishu.cn/lark-doc</loc></url>
        <url><loc>https://www.skills.sh/official</loc></url>
        <url><loc>https://www.skills.sh/docs/api</loc></url>
        <url><loc>https://www.skills.sh/vercel-labs/skills/find-skills</loc></url>
      </urlset>`;

    const entries = parseSkillsShCatalogPaths(xml);

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      owner: "vercel-labs",
      repo: "skills",
      skillName: "find-skills",
      detailPath: "/vercel-labs/skills/find-skills",
      detailUrl: `${SKILLS_SH_BASE_URL}/vercel-labs/skills/find-skills`,
    });
    expect(entries[1]).toMatchObject({
      owner: "site",
      repo: "open.feishu.cn",
      skillName: "lark-doc",
    });
    expect(parseSkillsShCatalogPaths("garbage")).toEqual([]);
  });

  it("merges search results with leaderboard matches first and dedupes", () => {
    const leaderboard = [
      {
        owner: "vercel-labs",
        repo: "skills",
        skillName: "find-skills",
        detailPath: "/vercel-labs/skills/find-skills",
        detailUrl: `${SKILLS_SH_BASE_URL}/vercel-labs/skills/find-skills`,
        rank: 1,
      },
    ];
    const catalog = [
      leaderboard[0],
      {
        owner: "demo",
        repo: "toolkit",
        skillName: "find-skills",
        detailPath: "/demo/toolkit/find-skills",
        detailUrl: `${SKILLS_SH_BASE_URL}/demo/toolkit/find-skills`,
      },
    ];

    const merged = mergeSkillsShSearchResults(leaderboard, catalog);

    expect(merged).toHaveLength(2);
    expect(merged[0]?.detailPath).toBe("/vercel-labs/skills/find-skills");
    expect(merged[1]?.detailPath).toBe("/demo/toolkit/find-skills");
    expect(mergeSkillsShSearchResults([], catalog)).toEqual(catalog);
    expect(mergeSkillsShSearchResults(leaderboard, [])).toEqual(leaderboard);
  });

  it("extracts SoftwareApplication JSON-LD metadata from detail pages", () => {
    const html = `<html><head>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}</script>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"find-skills","description":"Discover &amp; install skills.","url":"https://www.skills.sh/x"}</script>
    </head></html>`;

    expect(parseSkillsShJsonLd(html)).toEqual({
      name: "find-skills",
      description: "Discover & install skills.",
    });
    expect(parseSkillsShJsonLd("<html></html>")).toBeNull();
  });

  it("prefers the JSON-LD description over the meta description", () => {
    const html = `
      <head>
        <meta name="description" content="Meta summary." />
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"find-skills","description":"Structured description."}</script>
      </head>
      <body></body>
    `;

    const skill = parseSkillsShDetail(html, {
      owner: "demo",
      repo: "skills",
      skillName: "jsonld",
      detailPath: "/demo/skills/jsonld",
      detailUrl: "https://skills.sh/demo/skills/jsonld",
    });

    expect(skill?.description).toBe("Structured description.");
  });
});
