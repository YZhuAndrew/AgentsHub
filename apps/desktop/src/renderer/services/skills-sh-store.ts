import { parseSkillMd } from "@agentshub/core/skills/skill-frontmatter";
import type { RegistrySkill } from "@agentshub/shared/types";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";

export const SKILLS_SH_BASE_URL = "https://skills.sh";
export const SKILLS_SH_SITEMAP_INDEX_URL =
  "https://www.skills.sh/sitemap.xml";
/** Upstream sitemap content changes without notice; a day-scale TTL is
 * plenty for a search catalog and keeps refresh traffic negligible. */
export const SKILLS_SH_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

export const SKILLS_SH_FILTERS = [
  { key: "all", labelKey: "skill.skillsShFilter.all", path: "/" },
  { key: "trending", labelKey: "skill.skillsShFilter.trending", path: "/trending" },
  { key: "hot", labelKey: "skill.skillsShFilter.hot", path: "/hot" },
  { key: "official", labelKey: "skill.skillsShFilter.official", path: "/official" },
  { key: "audits", labelKey: "skill.skillsShFilter.audits", path: "/audits" },
  { key: "topic:react", labelKey: "skill.skillsShFilter.react", path: "/topic/react" },
  { key: "topic:nextjs", labelKey: "skill.skillsShFilter.nextjs", path: "/topic/nextjs" },
  { key: "topic:design", labelKey: "skill.skillsShFilter.design", path: "/topic/design" },
  { key: "topic:mobile", labelKey: "skill.skillsShFilter.mobile", path: "/topic/mobile" },
  {
    key: "topic:agent-workflows",
    labelKey: "skill.skillsShFilter.agentWorkflows",
    path: "/topic/agent-workflows",
  },
  { key: "topic:databases", labelKey: "skill.skillsShFilter.databases", path: "/topic/databases" },
  { key: "topic:testing", labelKey: "skill.skillsShFilter.testing", path: "/topic/testing" },
  { key: "topic:marketing", labelKey: "skill.skillsShFilter.marketing", path: "/topic/marketing" },
] as const;

export type SkillsShFilterKey = (typeof SKILLS_SH_FILTERS)[number]["key"];

const DEFAULT_COMPATIBILITY = [
  "claude",
  "codex",
  "cursor",
  "opencode",
  "zcode",
  "antigravity",
];
const DETAIL_PATH_PATTERN = /^\/([^/]+)\/([^/]+)\/([^/?#]+)\/?$/;
const HTML_ENTITY_MAP: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

export interface SkillsShLeaderboardEntry {
  owner: string;
  repo: string;
  skillName: string;
  detailPath: string;
  detailUrl: string;
  rank?: number;
  weeklyInstalls?: string;
}

export function normalizeSkillsShFilterKey(
  value?: string | null,
): SkillsShFilterKey {
  return SKILLS_SH_FILTERS.some((filter) => filter.key === value)
    ? (value as SkillsShFilterKey)
    : "all";
}

export function getSkillsShIndexUrl(filterKey?: string | null): string {
  const normalizedFilterKey = normalizeSkillsShFilterKey(filterKey);
  if (normalizedFilterKey === "all") {
    return SKILLS_SH_BASE_URL;
  }
  const filter =
    SKILLS_SH_FILTERS.find((item) => item.key === normalizedFilterKey) ??
    SKILLS_SH_FILTERS[0];
  return new URL(filter.path, SKILLS_SH_BASE_URL).toString();
}

function normalizeHtmlInput(html: string | null | undefined): string {
  return html ?? "";
}

export function parseSkillsShTotalCount(
  html: string | null | undefined,
): number | undefined {
  const match = normalizeHtmlInput(html).match(
    /(?:\\?"totalSkills\\?")\s*:\s*(\d+)/,
  );
  if (!match) {
    return undefined;
  }
  const count = Number.parseInt(match[1], 10);
  return Number.isFinite(count) ? count : undefined;
}

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, rawValue) => {
    const value = String(rawValue).toLowerCase();
    if (value.startsWith("#x")) {
      const code = Number.parseInt(value.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    }
    if (value.startsWith("#")) {
      const code = Number.parseInt(value.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    }
    return HTML_ENTITY_MAP[value] ?? entity;
  });
}

function normalizeWhitespace(input: string): string {
  return input
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeSearchTerm(term: string): string {
  return term
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function stripTags(input: string): string {
  return normalizeWhitespace(
    decodeHtmlEntities(
      input
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(
          /<\/(p|div|section|article|li|ul|ol|h1|h2|h3|h4|h5|h6|pre|code)>/gi,
          "\n",
        )
        .replace(/<[^>]+>/g, " "),
    ).replace(/[ \t]{2,}/g, " "),
  );
}

function htmlToText(html: string): string {
  return normalizeWhitespace(
    decodeHtmlEntities(
      html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(
          /<\/(p|div|section|article|header|footer|aside|main|nav|li|ul|ol|h1|h2|h3|h4|h5|h6|pre|code|blockquote|table|thead|tbody|tr)>/gi,
          "\n",
        )
        .replace(/<[^>]+>/g, ""),
    )
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n"),
  );
}

function humanizeSkillName(value: string): string {
  return value
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseFrontmatter(content: string): {
  name?: string;
  description?: string;
  tags: string[];
} {
  const frontmatter = parseSkillMd(content)?.frontmatter;

  return {
    name: frontmatter?.name || undefined,
    description: frontmatter?.description,
    tags: frontmatter?.tags ?? [],
  };
}

function getSectionLines(
  text: string,
  heading: string,
  stopHeadings: string[],
  preserveIndentation = false,
): string[] {
  const lines = text.split("\n");
  const startIndex = lines.findIndex(
    (line) => line.trim().toLowerCase() === heading.toLowerCase(),
  );
  if (startIndex === -1) {
    return [];
  }

  const stopSet = new Set(stopHeadings.map((line) => line.toLowerCase()));
  const collected: string[] = [];

  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const current = lines[index];
    const normalized = current.trim();
    if (stopSet.has(normalized.toLowerCase())) {
      break;
    }
    collected.push(preserveIndentation ? current : normalized);
  }

  return collected;
}

function normalizeSectionContent(lines: string[]): string {
  return normalizeWhitespace(lines.join("\n"));
}

function extractInstalledOnAgents(lines: string[]): string[] {
  return lines
    .map(
      (line) => line.match(/^([a-z0-9-]+)\s+\d+/i)?.[1]?.toLowerCase() ?? null,
    )
    .filter((value): value is string => Boolean(value));
}

function extractSimpleMetric(
  text: string,
  heading: string,
): string | undefined {
  const lines = getSectionLines(text, heading, [
    "Summary",
    "SKILL.md",
    "Weekly Installs",
    "Repository",
    "GitHub Stars",
    "Installed on",
    "Security audits",
  ]);
  return normalizeSectionContent(lines) || undefined;
}

export function parseSkillsShLeaderboard(
  html: string | null | undefined,
  options?: { limit?: number },
): SkillsShLeaderboardEntry[] {
  const entries: SkillsShLeaderboardEntry[] = [];
  const seen = new Set<string>();
  const limit = options?.limit ?? 24;
  const normalizedHtml = normalizeHtmlInput(html).replace(/\\"/g, '"');
  const linkPattern =
    /<a[^>]+href="(\/[^"/?#]+\/[^"/?#]+\/[^"/?#]+\/?)"[^>]*>([\s\S]*?)<\/a>/gi;

  const addEntry = (entry: SkillsShLeaderboardEntry) => {
    if (seen.has(entry.detailPath) || entries.length >= limit) {
      return;
    }
    seen.add(entry.detailPath);
    entries.push(entry);
  };

  let match: RegExpExecArray | null;
  while ((match = linkPattern.exec(normalizedHtml)) !== null) {
    const detailPath = match[1];
    if (seen.has(detailPath)) {
      continue;
    }

    const parsed = detailPath.match(DETAIL_PATH_PATTERN);
    if (!parsed) {
      continue;
    }

    const [, owner, repo, skillName] = parsed;
    const anchorText = stripTags(match[2]);
    const rank = Number.parseInt(anchorText.match(/^(\d+)\b/)?.[1] ?? "", 10);
    const weeklyInstalls = anchorText.match(/(\d+(?:\.\d+)?[KMB]?)\s*$/i)?.[1];

    addEntry({
      owner,
      repo,
      skillName: decodeURIComponent(skillName),
      detailPath,
      detailUrl: new URL(detailPath, SKILLS_SH_BASE_URL).toString(),
      rank: Number.isFinite(rank) ? rank : undefined,
      weeklyInstalls,
    });

    if (entries.length >= limit) {
      break;
    }
  }

  const dataPattern =
    /"source":"([^"]+\/[^"]+)","skillId":"([^"]+)","name":"([^"]+)"/g;
  while (
    entries.length < limit &&
    (match = dataPattern.exec(normalizedHtml)) !== null
  ) {
    const [, source, skillId] = match;
    const [owner, repo] = source.split("/");
    if (!owner || !repo || !skillId) {
      continue;
    }
    const detailPath = `/${owner}/${repo}/${skillId}`;
    if (!DETAIL_PATH_PATTERN.test(detailPath)) {
      continue;
    }
    addEntry({
      owner,
      repo,
      skillName: decodeURIComponent(skillId),
      detailPath,
      detailUrl: new URL(detailPath, SKILLS_SH_BASE_URL).toString(),
      weeklyInstalls: undefined,
    });
  }

  return entries;
}

export function filterSkillsShLeaderboardEntries(
  entries: readonly SkillsShLeaderboardEntry[],
  query: string,
): SkillsShLeaderboardEntry[] {
  const normalizedQuery = normalizeSearchTerm(query);
  if (!normalizedQuery) {
    return entries.slice();
  }
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  return entries.filter((entry) => {
    const haystack = normalizeSearchTerm(
      [
        entry.owner,
        entry.repo,
        entry.skillName,
        entry.detailPath,
        entry.detailUrl,
      ].join(" "),
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

function extractMetaDescription(html: string): string | undefined {
  // Upstream dropped the "Summary" section heading; the description now
  // lives in head metadata only.
  const patterns = [
    /<meta\s+name="description"\s+content="([^"]*)"/i,
    /<meta\s+property="og:description"\s+content="([^"]*)"/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    const value = match?.[1];
    if (value?.trim()) {
      return normalizeWhitespace(decodeHtmlEntities(value));
    }
  }
  return undefined;
}

export interface SkillsShJsonLdMetadata {
  name?: string;
  description?: string;
}

/** Extract the SoftwareApplication JSON-LD block, which upstream keeps
 * stable across layout redesigns. */
export function parseSkillsShJsonLd(html: string | null | undefined) {
  const normalized = normalizeHtmlInput(html);
  const pattern =
    /<script\s+type="application\/ld\+json">\s*(\{[\s\S]*?\})\s*<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) {
    const data = parseJson<Record<string, unknown>>(match[1], {});
    if (data["@type"] !== "SoftwareApplication") continue;
    const metadata: SkillsShJsonLdMetadata = {};
    if (typeof data.name === "string" && data.name.trim()) {
      metadata.name = data.name.trim();
    }
    if (typeof data.description === "string" && data.description.trim()) {
      metadata.description = normalizeWhitespace(
        decodeHtmlEntities(data.description),
      );
    }
    return metadata.name || metadata.description ? metadata : null;
  }
  return null;
}

/** Parse the sitemap index into the skills-only sitemap URLs. */
export function parseSkillsShSitemapIndex(xml: string | null | undefined) {
  const locs = [...normalizeHtmlInput(xml).matchAll(/<loc>([^<]*)<\/loc>/gi)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  return locs.filter((loc) => /sitemap-skills-\d+\.xml$/.test(loc));
}

/** Parse a skills sitemap into catalog entries with the same shape as
 * leaderboard entries, so search and hydration share one code path. */
export function parseSkillsShCatalogPaths(
  xml: string | null | undefined,
): SkillsShLeaderboardEntry[] {
  const entries: SkillsShLeaderboardEntry[] = [];
  const seen = new Set<string>();
  for (const match of normalizeHtmlInput(xml).matchAll(
    /<loc>([^<]*)<\/loc>/gi,
  )) {
    let url: URL;
    try {
      url = new URL(match[1].trim());
    } catch {
      continue;
    }
    const parsed = url.pathname.match(DETAIL_PATH_PATTERN);
    if (!parsed) continue;
    const [, owner, repo, skillName] = parsed;
    const detailPath = url.pathname.replace(/\/+$/, "") || url.pathname;
    if (seen.has(detailPath)) continue;
    seen.add(detailPath);
    entries.push({
      owner,
      repo,
      skillName: decodeURIComponent(skillName),
      detailPath,
      // Normalize to the canonical non-www base so catalog entries share
      // one detail-cache namespace with leaderboard entries.
      detailUrl: new URL(detailPath, SKILLS_SH_BASE_URL).toString(),
    });
  }
  return entries;
}

/** Leaderboard matches keep their rank order; catalog-only matches follow. */
export function mergeSkillsShSearchResults(
  leaderboardMatches: SkillsShLeaderboardEntry[],
  catalogMatches: SkillsShLeaderboardEntry[],
): SkillsShLeaderboardEntry[] {
  const merged: SkillsShLeaderboardEntry[] = [];
  const seen = new Set<string>();
  for (const entry of [...leaderboardMatches, ...catalogMatches]) {
    if (seen.has(entry.detailPath)) continue;
    seen.add(entry.detailPath);
    merged.push(entry);
  }
  return merged;
}

export function parseSkillsShDetail(
  html: string | null | undefined,
  entry: SkillsShLeaderboardEntry,
): RegistrySkill | null {
  const text = htmlToText(normalizeHtmlInput(html));
  const summary = normalizeSectionContent(
    getSectionLines(text, "Summary", [
      "SKILL.md",
      "Weekly Installs",
      "Repository",
      "GitHub Stars",
      "Installed on",
      "Security audits",
    ]),
  );
  const skillMd = normalizeSectionContent(
    getSectionLines(
      text,
      "SKILL.md",
      [
        "Weekly Installs",
        "Repository",
        "GitHub Stars",
        "Installed on",
        "Security audits",
      ],
      true,
    ),
  );

  const metaDescription = extractMetaDescription(normalizeHtmlInput(html));
  const jsonLd = parseSkillsShJsonLd(normalizeHtmlInput(html));
  if (!summary && !skillMd && !metaDescription && !jsonLd) {
    return null;
  }

  const repositoryLabel = extractSimpleMetric(text, "Repository");
  const repository = repositoryLabel?.match(
    /^[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/,
  )
    ? repositoryLabel
    : `${entry.owner}/${entry.repo}`;
  const weeklyInstalls =
    extractSimpleMetric(text, "Weekly Installs") || entry.weeklyInstalls;
  const githubStars = extractSimpleMetric(text, "GitHub Stars");
  const installedOn = extractInstalledOnAgents(
    getSectionLines(text, "Installed on", ["Security audits"]),
  );
  const securityAudits = getSectionLines(text, "Security audits", [])
    .map((line) => line.trim())
    .filter(Boolean);

  const frontmatter = parseFrontmatter(skillMd);
  const displayName =
    frontmatter.name?.trim() || humanizeSkillName(entry.skillName);
  const description =
    summary ||
    jsonLd?.description ||
    metaDescription ||
    frontmatter.description?.trim() ||
    `${displayName} community skill`;
  const compatibility =
    installedOn.length > 0
      ? Array.from(new Set(installedOn))
      : DEFAULT_COMPATIBILITY;
  const sourceUrl = repository.match(/^[^/\s]+\/[^/\s]+$/)
    ? `https://github.com/${repository}`
    : new URL(entry.detailPath, SKILLS_SH_BASE_URL).toString();
  const tags =
    frontmatter.tags.length > 0
      ? frontmatter.tags
      : Array.from(
          new Set(
            [entry.owner, entry.repo, ...entry.skillName.split(/[-_]+/)]
              .map((tag) => tag.trim().toLowerCase())
              .filter(Boolean),
          ),
        );
  return {
    slug: slugify(`${entry.owner}-${entry.repo}-${entry.skillName}`),
    name: displayName,
    install_name: entry.skillName,
    source_id: buildSkillSourceId({
      sourceType: "skills-sh",
      sourceUrl: SKILLS_SH_BASE_URL,
      skillPath: entry.detailPath,
    }),
    source_label: "skills.sh",
    description,
    category: "general",
    author: entry.owner,
    source_url: sourceUrl,
    store_url: entry.detailUrl,
    tags,
    version: "1.0.0",
    content: skillMd || `# ${displayName}\n\n${description}`,
    compatibility,
    weekly_installs: weeklyInstalls,
    github_stars: githubStars,
    installed_on: installedOn.length > 0 ? installedOn : undefined,
    security_audits: securityAudits.length > 0 ? securityAudits : undefined,
  };
}
