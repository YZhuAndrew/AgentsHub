/**
 * GitHub import summary must list per-skill failure reasons, not only
 * aggregate counts (Skill Git clone resilience FR-3).
 *
 * Field defect: a 60s clone timeout on a large skill repository surfaced as
 * "failed 1" with no reason, while the sanitized diagnostic existed in the
 * error object and was dropped on the floor.
 */
import { describe, expect, it, vi } from "vitest";
import { formatGitHubImportSummary } from "../../../src/renderer/components/skill/useCreateSkillGithubImport";

function t(key: string, defaultValue?: string): string {
  return defaultValue ?? key;
}

describe("formatGitHubImportSummary", () => {
  it("returns only the counts line when nothing failed", () => {
    const summary = {
      importedCount: 2,
      reviewRequired: [],
      skipped: [],
      failed: [],
    };

    expect(formatGitHubImportSummary(summary, 2, t)).toBe(
      "Imported 2 / 2, awaiting review 0, skipped 0, failed 0.",
    );
  });

  it("appends a labeled block with each failure reason", () => {
    const summary = {
      importedCount: 0,
      reviewRequired: [],
      skipped: [],
      failed: [
        "photo-abstract-editorial: Git clone timed out after 60s of no progress for URL: https://github.com/owner/repo ; DNS hint: github.com resolved to 172.182.252.133",
        "other-skill: HTTP 404 fetching remote content",
      ],
    };

    const rendered = formatGitHubImportSummary(summary, 2, t);
    expect(rendered).toContain("Imported 0 / 2, awaiting review 0, skipped 0, failed 2.");
    expect(rendered).toContain("Failures:");
    expect(rendered).toContain(
      "- photo-abstract-editorial: Git clone timed out after 60s of no progress",
    );
    expect(rendered).toContain("- other-skill: HTTP 404 fetching remote content");
  });

  it("keeps the counts sentence unchanged for skipped-only outcomes", () => {
    const summary = {
      importedCount: 0,
      reviewRequired: [],
      skipped: ["already-installed"],
      failed: [],
    };

    expect(formatGitHubImportSummary(summary, 1, t)).toBe(
      "Imported 0 / 1, awaiting review 0, skipped 1, failed 0.",
    );
  });
});
