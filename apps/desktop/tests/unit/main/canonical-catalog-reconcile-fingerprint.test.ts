/**
 * @vitest-environment node
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  canonicalReconcileMarkerPath,
  materializeCanonicalStorageShadow,
  readCanonicalReconcileMarker,
  writeRuntimeLayoutState,
} from "@agentshub/core";
import { afterEach, describe, expect, it } from "vitest";

import DatabaseAdapter from "../../../src/main/database/sqlite";
import {
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
} from "../../../src/main/database/schema";
import {
  configureRuntimePaths,
  resetRuntimePaths,
} from "../../../src/main/runtime-paths";
import {
  evaluateCanonicalCatalogFastPath,
  reconcileCanonicalStorageCatalog,
} from "../../../src/main/services/canonical-storage-self-heal";

interface Fixture {
  activeRoot: string;
  dataPath: string;
  databasePath: string;
  skillBundlePath: string;
  skillMarkdownPath: string;
}

describe("canonical catalog reconcile fingerprint fast path", () => {
  const roots: string[] = [];
  const evaluations: Array<
    ReturnType<typeof evaluateCanonicalCatalogFastPath>
  > = [];
  const evaluate = (input: { activeRoot: string; databasePath: string }) => {
    const result = evaluateCanonicalCatalogFastPath(input);
    evaluations.push(result);
    return result;
  };

  afterEach(() => {
    evaluations.length = 0;
    resetRuntimePaths();
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  function fixture(options: { skillContent?: string } = {}): Fixture {
    const activeRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-catalog-fingerprint-"),
    );
    roots.push(activeRoot);
    configureRuntimePaths({ userDataPath: activeRoot });
    writeRuntimeLayoutState(activeRoot);

    const skillContent = options.skillContent ?? "# Writer\n";
    const skillFile = path.join(activeRoot, "SKILL.md");
    fs.writeFileSync(skillFile, skillContent);
    const graphPath = path.join(activeRoot, "graph-src");
    materializeCanonicalStorageShadow({
      targetPath: graphPath,
      createdAt: "2026-09-01T00:00:00.000Z",
      prompts: {
        prompts: [],
        promptVersions: [],
        folders: [],
        promptRelations: [],
        outputFormatItems: [],
      },
      skills: [
        {
          skill: {
            id: "skill-1",
            name: "writer",
            content: skillContent,
            instructions: skillContent,
            protocol_type: "skill",
            tags: [],
            is_favorite: false,
            currentVersion: 1,
            versionTrackingEnabled: true,
            created_at: Date.parse("2026-09-01T00:00:00.000Z"),
            updated_at: Date.parse("2026-09-01T00:00:00.000Z"),
          },
          versions: [],
          packageFiles: [{ path: "SKILL.md", sourcePath: skillFile }],
        },
      ],
    });
    const dataPath = path.join(activeRoot, "data");
    fs.mkdirSync(dataPath, { recursive: true });
    for (const entry of fs.readdirSync(graphPath)) {
      fs.renameSync(path.join(graphPath, entry), path.join(dataPath, entry));
    }
    fs.rmSync(graphPath, { recursive: true, force: true });

    const databasePath = path.join(dataPath, "prompthub.db");
    const database = new DatabaseAdapter(databasePath);
    database.exec(SCHEMA_TABLES);
    database.exec(SCHEMA_INDEXES);
    database.run(
      "INSERT INTO settings (key, value) VALUES (?, ?)",
      "theme",
      "dark",
    );
    database.close();
    return {
      activeRoot,
      dataPath,
      databasePath,
      skillBundlePath: path.join(dataPath, "skills", "skill-1"),
      skillMarkdownPath: path.join(
        dataPath,
        "skills",
        "skill-1",
        "files",
        "SKILL.md",
      ),
    };
  }

  function reconcile(fixture: Fixture) {
    return reconcileCanonicalStorageCatalog({
      activeRoot: fixture.activeRoot,
      databasePath: fixture.databasePath,
      evaluateFastPath: evaluate,
    });
  }

  function bootstrap(fixture: Fixture) {
    const result = reconcile(fixture);
    expect(result).toEqual({ status: "rebuilt" });
    const marker = readCanonicalReconcileMarker(fixture.activeRoot);
    expect(marker).not.toBeNull();
    expect(marker?.fsFingerprint).toMatch(/^[0-9a-f]{64}$/u);
    expect(marker?.promptGraphHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(marker?.resourceCatalogHash).toMatch(/^[0-9a-f]{64}$/u);
    evaluations.length = 0;
    return marker;
  }

  it("returns current without staging when the marker matches an unchanged restart", () => {
    const input = fixture();
    bootstrap(input);

    expect(evaluations.length).toBe(0);
    expect(reconcile(input)).toEqual({ status: "current" });
    expect(evaluations.length).toBe(1);
    expect(evaluations[0]?.status).toBe("current");

    const markerAfter = readCanonicalReconcileMarker(input.activeRoot);
    expect(markerAfter?.fsFingerprint).toBe(
      readCanonicalReconcileMarker(input.activeRoot)?.fsFingerprint,
    );
  });

  it("falls back to the staged path on an mtime-only touch and refreshes the marker", () => {
    const input = fixture();
    const markerBefore = bootstrap(input);

    const later = new Date(Date.now() + 5000);
    fs.utimesSync(input.skillMarkdownPath, later, later);

    expect(reconcile(input)).toEqual({ status: "current" });
    expect(evaluations[0]).toBeNull();

    const markerAfter = readCanonicalReconcileMarker(input.activeRoot);
    expect(markerAfter).not.toBeNull();
    expect(markerAfter?.fsFingerprint).not.toBe(markerBefore?.fsFingerprint);
    expect(markerAfter?.promptGraphHash).toBe(markerBefore?.promptGraphHash);
    expect(markerAfter?.resourceCatalogHash).toBe(
      markerBefore?.resourceCatalogHash,
    );
  });

  it("rebuilds when canonical skill content is republished on disk", () => {
    const input = fixture();
    bootstrap(input);

    const updated = fixture({ skillContent: "# Writer v2\n" });
    fs.rmSync(input.skillBundlePath, { recursive: true, force: true });
    fs.cpSync(updated.skillBundlePath, input.skillBundlePath, {
      recursive: true,
      dereference: false,
      preserveTimestamps: true,
    });
    fs.rmSync(updated.activeRoot, { recursive: true, force: true });
    roots.splice(roots.indexOf(updated.activeRoot), 1);

    const markerBefore = readCanonicalReconcileMarker(input.activeRoot);
    expect(reconcile(input)).toEqual({ status: "rebuilt" });
    expect(evaluations[0]).toBeNull();

    const database = new DatabaseAdapter(input.databasePath, {
      readOnly: true,
    });
    try {
      expect(
        database.get("SELECT content FROM skills WHERE id = ?", "skill-1"),
      ).toEqual({ content: "# Writer v2\n" });
    } finally {
      database.close();
    }

    const markerAfter = readCanonicalReconcileMarker(input.activeRoot);
    expect(markerAfter?.resourceCatalogHash).not.toBe(
      markerBefore?.resourceCatalogHash,
    );

    evaluations.length = 0;
    expect(reconcile(input)).toEqual({ status: "current" });
    expect(evaluations[0]?.status).toBe("current");
  });

  it("rebuilds when only the database catalog drifted from the marker", () => {
    const input = fixture();
    bootstrap(input);

    const database = new DatabaseAdapter(input.databasePath);
    database.run("UPDATE canonical_resources SET revision = revision + 1");
    database.close();

    expect(reconcile(input)).toEqual({ status: "rebuilt" });
    expect(evaluations[0]).toBeNull();

    const databaseAfter = new DatabaseAdapter(input.databasePath, {
      readOnly: true,
    });
    try {
      expect(
        databaseAfter.get("SELECT revision FROM canonical_resources"),
      ).toMatchObject({ revision: 1 });
    } finally {
      databaseAfter.close();
    }

    evaluations.length = 0;
    expect(reconcile(input)).toEqual({ status: "current" });
    expect(evaluations[0]?.status).toBe("current");
  });

  it("ignores corrupt or unknown-version markers and rewrites them", () => {
    const input = fixture();
    const markerBefore = bootstrap(input);
    const markerPath = canonicalReconcileMarkerPath(input.activeRoot);
    fs.writeFileSync(markerPath, "{corrupt marker");

    expect(reconcile(input)).toEqual({ status: "current" });
    expect(evaluations[0]).toBeNull();

    const rewritten = readCanonicalReconcileMarker(input.activeRoot);
    expect(rewritten).not.toBeNull();
    expect(rewritten?.fsFingerprint).toBe(markerBefore?.fsFingerprint);
    expect(rewritten?.promptGraphHash).toBe(markerBefore?.promptGraphHash);
  });

  it("keeps the fast path when only non-staging data changes", () => {
    const input = fixture();
    bootstrap(input);

    const database = new DatabaseAdapter(input.databasePath);
    database.run(
      "UPDATE settings SET value = ? WHERE key = ?",
      "light",
      "theme",
    );
    database.close();
    fs.mkdirSync(path.join(input.dataPath, "agent-appearance"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(input.dataPath, "agent-appearance", "theme.txt"),
      "dark",
    );
    fs.writeFileSync(path.join(input.dataPath, ".DS_Store"), "finder");
    fs.mkdirSync(path.join(input.dataPath, ".trash"), { recursive: true });
    fs.writeFileSync(path.join(input.dataPath, ".trash", "gone.md"), "gone");
    fs.mkdirSync(path.join(input.dataPath, "plugins"), { recursive: true });
    fs.writeFileSync(
      path.join(input.dataPath, "plugins", "market-cache.json"),
      "{}",
    );

    expect(reconcile(input)).toEqual({ status: "current" });
    expect(evaluations[0]?.status).toBe("current");
  });
});
