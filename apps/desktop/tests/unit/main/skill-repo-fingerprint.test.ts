import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { computeRepoDirectoryFingerprint } from "../../../src/main/services/skill-repo-sync";

const roots: string[] = [];

function createRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-fingerprint-"));
  roots.push(root);
  fs.writeFileSync(path.join(root, "SKILL.md"), "# Demo\n", "utf8");
  fs.mkdirSync(path.join(root, "assets"));
  fs.writeFileSync(
    path.join(root, "assets", "logo.svg"),
    "<svg/>",
    "utf8",
  );
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("computeRepoDirectoryFingerprint hydration-marker stability", () => {
  it("is stable when only the canonical bundle-hash marker changes", async () => {
    const repo = createRepo();
    const markerPath = path.join(repo, ".canonical-bundle-hash");
    fs.writeFileSync(markerPath, "a".repeat(64), "utf8");
    const fingerprintA = await computeRepoDirectoryFingerprint(repo);

    // Hydration rewrites the marker after every bundle republish; the
    // fingerprint must not treat that as a package change.
    fs.writeFileSync(markerPath, "b".repeat(64), "utf8");
    const fingerprintB = await computeRepoDirectoryFingerprint(repo);

    expect(fingerprintB).toBe(fingerprintA);
  });

  it("changes when real package content changes", async () => {
    const repo = createRepo();
    const before = await computeRepoDirectoryFingerprint(repo);
    fs.writeFileSync(path.join(repo, "SKILL.md"), "# Demo v2\n", "utf8");
    const after = await computeRepoDirectoryFingerprint(repo);

    expect(after).not.toBe(before);
  });
});
