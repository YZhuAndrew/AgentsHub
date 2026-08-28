import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DatabaseAdapter, SCHEMA } from "@prompthub/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CanonicalSkillDB } from "../src/canonical-skill-db";
import {
  RESOURCE_BUNDLE_MANIFEST_FILE,
  calculateResourceBundleContentHash,
  type ResourceBundleManifest,
} from "../src/resource-bundle";
import {
  getCanonicalSkillWorkspacePath,
  hydrateCanonicalSkillWorkspace,
} from "../src/canonical-skill-library";
import { configureRuntimePaths, resetRuntimePaths } from "../src/runtime-paths";
import {
  writeCanonicalStorageAuthority,
  writeRuntimeLayoutState,
} from "../src";

function writeWorkspaceSentinel(workspacePath: string): string {
  const sentinelPath = path.join(workspacePath, "hydration-sentinel.txt");
  fs.writeFileSync(sentinelPath, "sentinel");
  return sentinelPath;
}

describe("canonical Skill workspace hydration change detection", () => {
  let root: string;
  let database: DatabaseAdapter.Database;
  let skillDb: CanonicalSkillDB;
  let sourcePath: string;
  let skillId: string;
  let workspacePath: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "prompthub-hydration-"));
    configureRuntimePaths({ userDataPath: root });
    writeRuntimeLayoutState(root);
    writeCanonicalStorageAuthority(root, {
      consistencyId: "d".repeat(64),
      operationId: "hydration-test",
    });
    database = new DatabaseAdapter(":memory:");
    database.exec(SCHEMA);
    skillDb = new CanonicalSkillDB(database);
    sourcePath = path.join(root, "incoming-skill");
    fs.mkdirSync(sourcePath);
    fs.writeFileSync(path.join(sourcePath, "SKILL.md"), "# Initial\n");
    const created = skillDb.create({
      name: "hydration-skill",
      protocol_type: "skill",
      content: "Initial",
      is_favorite: false,
      local_repo_path: sourcePath,
    });
    skillId = created.id;
    workspacePath = getCanonicalSkillWorkspacePath(skillId);
    expect(fs.readFileSync(path.join(workspacePath, "SKILL.md"), "utf8")).toBe(
      "# Initial\n",
    );
  });

  afterEach(() => {
    database.close();
    resetRuntimePaths();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("keeps an unchanged workspace intact instead of re-materializing it", () => {
    const sentinelPath = writeWorkspaceSentinel(workspacePath);

    const result = hydrateCanonicalSkillWorkspace(skillId);

    expect(result).toBe(workspacePath);
    expect(fs.existsSync(sentinelPath)).toBe(true);
    expect(fs.readFileSync(path.join(workspacePath, "SKILL.md"), "utf8")).toBe(
      "# Initial\n",
    );
  });

  it("re-materializes the workspace when the marker hash goes stale", () => {
    const sentinelPath = writeWorkspaceSentinel(workspacePath);
    fs.writeFileSync(
      path.join(workspacePath, ".canonical-bundle-hash"),
      "0".repeat(64),
    );

    const result = hydrateCanonicalSkillWorkspace(skillId);

    expect(result).toBe(workspacePath);
    expect(fs.existsSync(sentinelPath)).toBe(false);
    expect(fs.readFileSync(path.join(workspacePath, "SKILL.md"), "utf8")).toBe(
      "# Initial\n",
    );
  });

  it("re-materializes the workspace when the marker is missing", () => {
    const sentinelPath = writeWorkspaceSentinel(workspacePath);
    fs.rmSync(path.join(workspacePath, ".canonical-bundle-hash"));

    const result = hydrateCanonicalSkillWorkspace(skillId);

    expect(result).toBe(workspacePath);
    expect(fs.existsSync(sentinelPath)).toBe(false);
    expect(
      fs.existsSync(path.join(workspacePath, ".canonical-bundle-hash")),
    ).toBe(true);
  });

  it("picks up new bundle content after a republish", () => {
    fs.writeFileSync(path.join(workspacePath, "SKILL.md"), "# Edited\n");
    skillDb.update(skillId, {
      content: "Edited",
      directory_fingerprint: "f".repeat(64),
    });

    expect(
      fs.readFileSync(path.join(workspacePath, "SKILL.md"), "utf8"),
    ).toBe("# Edited\n");
    expect(
      fs.existsSync(path.join(workspacePath, ".canonical-bundle-hash")),
    ).toBe(true);
  });

  it("keeps OS metadata files out of the canonical skill bundle", () => {
    const metadataSource = path.join(root, "metadata-skill-source");
    fs.mkdirSync(metadataSource);
    fs.writeFileSync(path.join(metadataSource, "SKILL.md"), "# Meta\n");
    fs.writeFileSync(path.join(metadataSource, ".DS_Store"), "finder junk");
    fs.mkdirSync(path.join(metadataSource, "scripts"));
    fs.writeFileSync(
      path.join(metadataSource, "scripts", "Thumbs.db"),
      "explorer junk",
    );

    const created = skillDb.create({
      name: "metadata-skill",
      protocol_type: "skill",
      content: "Meta",
      is_favorite: false,
      local_repo_path: metadataSource,
    });

    const metadataWorkspace = getCanonicalSkillWorkspacePath(created.id);
    expect(
      fs.readFileSync(path.join(metadataWorkspace, "SKILL.md"), "utf8"),
    ).toBe("# Meta\n");
    expect(fs.existsSync(path.join(metadataWorkspace, ".DS_Store"))).toBe(
      false,
    );
    expect(
      fs.existsSync(path.join(metadataWorkspace, "scripts", "Thumbs.db")),
    ).toBe(false);
  });

  it("hydrates a poisoned manifest that still declares a removed OS-metadata payload", () => {
    // Simulate data published by an older build that recorded Finder junk
    // into the manifest before the file was swept away.
    const bundlePath = path.join(root, "data", "skills", skillId);
    const manifestPath = path.join(bundlePath, RESOURCE_BUNDLE_MANIFEST_FILE);
    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, "utf8"),
    ) as ResourceBundleManifest;
    manifest.payloadFiles.push({
      path: "files/.DS_Store",
      role: "package",
      size: 8,
      sha256: "e".repeat(64),
    });
    manifest.contentHash = calculateResourceBundleContentHash(manifest);
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    // The workspace hash no longer matches, forcing a full re-materialization
    // that used to ENOENT on the declared-but-removed payload.
    fs.writeFileSync(
      path.join(workspacePath, ".canonical-bundle-hash"),
      "0".repeat(64),
    );

    const result = hydrateCanonicalSkillWorkspace(skillId);

    expect(result).toBe(workspacePath);
    expect(fs.existsSync(path.join(workspacePath, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(workspacePath, ".DS_Store"))).toBe(false);
  });
});
