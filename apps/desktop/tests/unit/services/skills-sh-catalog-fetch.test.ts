import { describe, expect, it, vi } from "vitest";

import { createDeferred } from "../components/skill-store-remote.test-fixtures";
import { fetchSkillsShCatalogEntries } from "../../../src/renderer/components/skill/store-remote-sync";
import { SKILLS_SH_SITEMAP_INDEX_URL } from "../../../src/renderer/services/skills-sh-store";

function sitemapIndexXml(pageCount: number): string {
  const locs = Array.from(
    { length: pageCount },
    (_, index) => `<loc>https://skills.sh/sitemap-skills-${index}.xml</loc>`,
  ).join("");
  return `<sitemapindex>${locs}</sitemapindex>`;
}

function catalogPageXml(skillId: string): string {
  return `<urlset><loc>https://skills.sh/owner-${skillId}/repo/skill</loc></urlset>`;
}

describe("fetchSkillsShCatalogEntries", () => {
  it("caps concurrent sitemap page fetches at the shared concurrency limit", async () => {
    const pageCount = 9;
    let inFlight = 0;
    let peak = 0;
    const gates = Array.from({ length: pageCount }, () =>
      createDeferred<string | null>(),
    );
    const fetchPage = vi.fn(async (url: string) => {
      if (url === SKILLS_SH_SITEMAP_INDEX_URL) {
        return sitemapIndexXml(pageCount);
      }
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      const index = Number(url.match(/sitemap-skills-(\d+)\.xml$/u)?.[1]);
      const gate = gates[index];
      if (!gate) return null;
      const xml = await gate.promise;
      inFlight -= 1;
      return xml;
    });

    const pending = fetchSkillsShCatalogEntries(fetchPage);

    // The index plus exactly the shared concurrency limit of pages may be
    // in flight while every page is still gated; the historical
    // implementation opened all pages at once (peak = pageCount).
    await vi.waitFor(() => {
      expect(fetchPage).toHaveBeenCalledTimes(1 + 4);
    });
    expect(peak).toBeLessThanOrEqual(4);

    for (const [index, gate] of gates.entries()) {
      gate.resolve(catalogPageXml(String(index)));
    }
    const entries = await pending;
    expect(fetchPage).toHaveBeenCalledTimes(1 + pageCount);
    expect(entries).toHaveLength(pageCount);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it("skips failed pages and still returns the successful entries", async () => {
    const fetchPage = vi.fn(async (url: string) => {
      if (url === SKILLS_SH_SITEMAP_INDEX_URL) {
        return sitemapIndexXml(3);
      }
      if (url.endsWith("sitemap-skills-1.xml")) {
        return null;
      }
      return catalogPageXml(url.endsWith("sitemap-skills-0.xml") ? "a" : "b");
    });

    const entries = await fetchSkillsShCatalogEntries(fetchPage);

    expect(entries).toHaveLength(2);
  });

  it("propagates index failures to the caller", async () => {
    const fetchPage = vi.fn(async () => {
      throw new Error("offline");
    });

    await expect(fetchSkillsShCatalogEntries(fetchPage)).rejects.toThrow(
      "offline",
    );
  });
});
