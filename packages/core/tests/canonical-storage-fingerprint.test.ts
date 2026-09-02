import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  canonicalReconcileMarkerPath,
  computeCanonicalStagingFingerprint,
  readCanonicalReconcileMarker,
  writeCanonicalReconcileMarker,
} from "../src/canonical-storage-fingerprint";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function createRoot(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(root);
  return root;
}

interface StagingFixture {
  dataPath: string;
  promptMarkdownPath: string;
  skillEntryPath: string;
}

function createStagingData(root: string): StagingFixture {
  const dataPath = path.join(root, "data");
  fs.mkdirSync(path.join(dataPath, "prompts"), { recursive: true });
  fs.mkdirSync(path.join(dataPath, "folders"), { recursive: true });
  fs.mkdirSync(path.join(dataPath, "skills", "skill-1", "files"), {
    recursive: true,
  });
  const promptMarkdownPath = path.join(dataPath, "prompts", "prompt.md");
  fs.writeFileSync(promptMarkdownPath, "# Prompt\n", "utf8");
  fs.writeFileSync(path.join(dataPath, "catalog.json"), "{}\n", "utf8");
  const skillEntryPath = path.join(
    dataPath,
    "skills",
    "skill-1",
    "files",
    "SKILL.md",
  );
  fs.writeFileSync(skillEntryPath, "# Skill\n", "utf8");
  return { dataPath, promptMarkdownPath, skillEntryPath };
}

function fingerprintOf(fixture: StagingFixture): string {
  return computeCanonicalStagingFingerprint(fixture.dataPath).fingerprint;
}

describe("computeCanonicalStagingFingerprint", () => {
  it("is stable for identical trees at different absolute paths", () => {
    const rootA = createRoot("prompthub-fp-a-");
    const rootB = createRoot("prompthub-fp-b-");
    const fixtureA = createStagingData(rootA);
    fs.cpSync(fixtureA.dataPath, path.join(rootB, "data"), {
      recursive: true,
      dereference: false,
      preserveTimestamps: true,
    });
    const fixtureB = {
      dataPath: path.join(rootB, "data"),
      promptMarkdownPath: path.join(rootB, "data", "prompts", "prompt.md"),
      skillEntryPath: path.join(
        rootB,
        "data",
        "skills",
        "skill-1",
        "files",
        "SKILL.md",
      ),
    };

    expect(fingerprintOf(fixtureB)).toBe(fingerprintOf(fixtureA));
    expect(fingerprintOf(fixtureA)).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("changes when staging file content size changes", () => {
    const root = createRoot("prompthub-fp-size-");
    const fixture = createStagingData(root);
    const before = fingerprintOf(fixture);
    fs.writeFileSync(fixture.promptMarkdownPath, "# Prompt with more text\n");
    expect(fingerprintOf(fixture)).not.toBe(before);
  });

  it("changes when staging file mtime changes without a content change", () => {
    const root = createRoot("prompthub-fp-mtime-");
    const fixture = createStagingData(root);
    const before = fingerprintOf(fixture);
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(fixture.skillEntryPath, later, later);
    expect(fingerprintOf(fixture)).not.toBe(before);
  });

  it("changes when a staging file or allow-listed root is added or removed", () => {
    const root = createRoot("prompthub-fp-add-remove-");
    const fixture = createStagingData(root);
    const baseline = fingerprintOf(fixture);

    const extraPath = path.join(fixture.dataPath, "prompts", "extra.md");
    fs.writeFileSync(extraPath, "extra", "utf8");
    const withExtra = fingerprintOf(fixture);
    expect(withExtra).not.toBe(baseline);

    fs.rmSync(extraPath);
    expect(fingerprintOf(fixture)).toBe(baseline);

    fs.writeFileSync(
      path.join(fixture.dataPath, "folders", "folder.json"),
      "{}",
    );
    const withFolder = fingerprintOf(fixture);
    expect(withFolder).not.toBe(baseline);
    fs.rmSync(path.join(fixture.dataPath, "folders", "folder.json"));
    expect(fingerprintOf(fixture)).toBe(baseline);

    fs.rmSync(path.join(fixture.dataPath, "prompts"), { recursive: true });
    expect(fingerprintOf(fixture)).not.toBe(baseline);
  });

  it("records symlink targets without following them", () => {
    const root = createRoot("prompthub-fp-symlink-");
    const fixture = createStagingData(root);
    const outsidePath = path.join(root, "outside.txt");
    fs.writeFileSync(outsidePath, "outside one", "utf8");
    const linkPath = path.join(fixture.dataPath, "skills", "linked-skill");
    fs.symlinkSync(path.join("..", "..", "outside.txt"), linkPath, "file");
    const withLink = fingerprintOf(fixture);

    fs.writeFileSync(outsidePath, "outside two", "utf8");
    expect(fingerprintOf(fixture)).toBe(withLink);

    fs.rmSync(linkPath);
    fs.symlinkSync(path.join("..", "..", "elsewhere.txt"), linkPath, "file");
    expect(fingerprintOf(fixture)).not.toBe(withLink);
  });

  it("ignores operational database files, temporary databases, OS metadata, and non-staging data-root entries", () => {
    const root = createRoot("prompthub-fp-ignored-");
    const fixture = createStagingData(root);
    const baseline = fingerprintOf(fixture);
    const dataPath = fixture.dataPath;

    fs.writeFileSync(path.join(dataPath, "prompthub.db"), "database bytes");
    fs.writeFileSync(path.join(dataPath, "prompthub.db-journal"), "journal");
    fs.writeFileSync(
      path.join(dataPath, `.catalog-rebuild-${crypto.randomUUID()}.db`),
      "staged bytes",
    );
    fs.writeFileSync(
      path.join(
        dataPath,
        "prompthub.db.backup-before-0.5.3.2026-08-14T08-34-00-283Z.db",
      ),
      "legacy backup",
    );
    fs.writeFileSync(path.join(dataPath, ".prompthub-0.5.3-backup-done"), "m");
    fs.writeFileSync(path.join(dataPath, ".DS_Store"), "finder");
    fs.mkdirSync(path.join(dataPath, ".trash"), { recursive: true });
    fs.writeFileSync(path.join(dataPath, ".trash", "deleted.md"), "gone");
    fs.mkdirSync(path.join(dataPath, "agent-appearance"), { recursive: true });
    fs.writeFileSync(
      path.join(dataPath, "agent-appearance", "theme.txt"),
      "dark",
    );
    fs.mkdirSync(path.join(fixture.dataPath, "plugins"), { recursive: true });
    fs.writeFileSync(path.join(dataPath, "plugins", "market-cache.json"), "{}");

    expect(fingerprintOf(fixture)).toBe(baseline);
  });

  it("ignores tolerated domain metadata files and OS metadata inside staging roots", () => {
    const root = createRoot("prompthub-fp-domain-meta-");
    const fixture = createStagingData(root);
    const baseline = fingerprintOf(fixture);
    const dataPath = fixture.dataPath;

    fs.mkdirSync(path.join(dataPath, "mcp"), { recursive: true });
    fs.writeFileSync(path.join(dataPath, "mcp", "library.json"), "{}");
    fs.writeFileSync(path.join(dataPath, "mcp", "market-sources.json"), "[]");
    fs.mkdirSync(path.join(dataPath, "plugins"), { recursive: true });
    fs.writeFileSync(path.join(dataPath, "plugins", "library.json"), "{}");
    fs.writeFileSync(path.join(dataPath, "plugins", "versions.json"), "{}");
    fs.mkdirSync(path.join(dataPath, "rules"), { recursive: true });
    fs.mkdirSync(path.join(dataPath, "rules", ".versions"), {
      recursive: true,
    });
    fs.mkdirSync(path.join(dataPath, "rules", "projects"), { recursive: true });
    fs.writeFileSync(
      path.join(dataPath, "skills", "skill-1", "files", ".DS_Store"),
      "finder",
    );
    fs.writeFileSync(
      path.join(dataPath, "skills", "skill-1", "files", "Thumbs.db"),
      "explorer",
    );

    expect(fingerprintOf(fixture)).toBe(baseline);
  });

  it("rejects a data root that is not a regular directory", () => {
    const root = createRoot("prompthub-fp-invalid-root-");
    const filePath = path.join(root, "not-a-directory");
    fs.writeFileSync(filePath, "file", "utf8");
    expect(() => computeCanonicalStagingFingerprint(filePath)).toThrow(
      /regular directory/u,
    );
  });
});

describe("canonical reconcile marker", () => {
  it("round-trips a written marker", () => {
    const root = createRoot("prompthub-fp-marker-");
    const data = {
      fsFingerprint: "f".repeat(64),
      promptGraphHash: "a".repeat(64),
      resourceCatalogHash: "b".repeat(64),
    };
    writeCanonicalReconcileMarker(root, data);

    expect(readCanonicalReconcileMarker(root)).toMatchObject(data);
    expect(fs.existsSync(canonicalReconcileMarkerPath(root))).toBe(true);
  });

  it("returns null for missing, corrupt, or unknown-version markers", () => {
    const root = createRoot("prompthub-fp-marker-invalid-");
    expect(readCanonicalReconcileMarker(root)).toBeNull();

    const markerPath = canonicalReconcileMarkerPath(root);
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(markerPath, "{not json");
    expect(readCanonicalReconcileMarker(root)).toBeNull();

    fs.writeFileSync(
      markerPath,
      JSON.stringify({
        kind: "prompthub-catalog-reconcile-fingerprint",
        version: 99,
        fsFingerprint: "f".repeat(64),
        promptGraphHash: "a".repeat(64),
        resourceCatalogHash: "b".repeat(64),
        recordedAt: "2026-09-01T00:00:00.000Z",
      }),
    );
    expect(readCanonicalReconcileMarker(root)).toBeNull();
  });

  it("leaves no temporary files behind after a write", () => {
    const root = createRoot("prompthub-fp-marker-atomic-");
    writeCanonicalReconcileMarker(root, {
      fsFingerprint: "0".repeat(64),
      promptGraphHash: "1".repeat(64),
      resourceCatalogHash: "2".repeat(64),
    });
    const cacheEntries = fs.readdirSync(path.join(root, "cache"));
    expect(cacheEntries).toEqual([
      path.basename(canonicalReconcileMarkerPath(root)),
    ]);
  });
});
