/**
 * @vitest-environment node
 *
 * FR-002 (skill-canonical-import-container-collision): Git-backed Skill
 * package install must complete under canonical-files storage authority.
 *
 * Field defect (2026-08-16, v0.8.3): every Git import failed with
 * "resource bundle contains undeclared directory: .prompthub" because the
 * install lifecycle wrote the legacy managed variant container onto
 * data/skills/<skillId>, the same directory the canonical skill bundle
 * occupies. This test reproduces the full install lifecycle against a
 * canonical-authority root; before the fix it fails with exactly that
 * error.
 *
 * The clone is simulated by copying a local fixture directory, and the
 * safety scan is disabled to keep the test hermetic — the regression lives
 * in the finalize/publish path, not in cloning or scanning.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gitCloneMock = vi.hoisted(() => vi.fn());

vi.mock("child_process", async () => {
  const actual =
    await vi.importActual<typeof import("child_process")>("child_process");
  return {
    ...actual,
    spawn: vi.fn(actual.spawn),
  };
});

vi.mock("../../../src/main/services/skill-installer-utils", async (
  importOriginal,
) => {
  const actual =
    await importOriginal<
      typeof import("../../../src/main/services/skill-installer-utils")
    >();
  return {
    ...actual,
    gitClone: gitCloneMock,
  };
});

import { writeCanonicalStorageAuthority } from "@agentshub/core";
import { closeDatabase, initDatabase } from "@agentshub/db";
import { CanonicalSkillDB } from "@agentshub/core";
import type {
  RegistrySkill,
  SkillPackageOperationRequest,
} from "@agentshub/shared/types";
import { configureRuntimePaths, refreshRuntimeStorageContext } from "../../../src/main/runtime-paths";
import {
  createDesktopSkillPackageLifecycleDependencies,
} from "../../../src/main/services/skill-package-lifecycle-desktop";
import { SkillPackageLifecycleService } from "../../../src/main/services/skill-package-lifecycle";

const registrySkill: RegistrySkill = {
  slug: "photo-abstract-editorial",
  name: "photo-abstract-editorial",
  install_name: "photo-abstract-editorial",
  description: "Create a clean, vertical editorial artwork",
  category: "design",
  source_id: "82d3d81303edf03b813e282803fb9c6182d3d81303edf03b813e282803fb9c61",
  source_label: "ZzzLc0405/photo-abstract-editorial",
  author: "ZzzLc0405",
  source_url: "https://github.com/ZzzLc0405/photo-abstract-editorial/tree/main",
  source_branch: "main",
  canonical_skill_path: "SKILL.md",
  tags: ["photo"],
  version: "1.0.0",
  content:
    "---\nname: photo-abstract-editorial\ndescription: test\n---\n\n# Photo Abstract Editorial\n",
};

describe("Git package install under canonical-files authority", () => {
  let root: string;
  let fixtureRepo: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "canonical-install-"));
    fs.mkdirSync(path.join(root, "data"), { recursive: true });
    writeCanonicalStorageAuthority(root, {
      consistencyId: "a".repeat(64),
      operationId: "op-install-test",
    });
    configureRuntimePaths({ userDataPath: root });
    refreshRuntimeStorageContext();

    fixtureRepo = path.join(root, "fixture-repo");
    fs.mkdirSync(path.join(fixtureRepo, "references"), { recursive: true });
    fs.writeFileSync(
      path.join(fixtureRepo, "SKILL.md"),
      registrySkill.content,
      "utf-8",
    );
    fs.writeFileSync(
      path.join(fixtureRepo, "references", "guide.md"),
      "Reference\n",
      "utf-8",
    );

    gitCloneMock.mockReset().mockImplementation(
      async (
        _url: string,
        destDir: string,
        _branch?: string,
        _onProgress?: unknown,
      ) => {
        await fs.promises.cp(fixtureRepo, destDir, { recursive: true });
      },
    );
  });

  afterEach(() => {
    refreshRuntimeStorageContext();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("completes the install and keeps the canonical bundle tree clean", async () => {
    const rawDb = initDatabase(path.join(root, "data", "prompthub.db"));
    const db = new CanonicalSkillDB(rawDb);
    const lifecycle = new SkillPackageLifecycleService(
      createDesktopSkillPackageLifecycleDependencies(db as never),
    );
    const request: SkillPackageOperationRequest = {
      operation: "install",
      registrySkill,
      source: {
        kind: "remote-git",
        repoUrl: "https://github.com/ZzzLc0405/photo-abstract-editorial",
        branch: "main",
        skillName: "photo-abstract-editorial",
      },
      content: registrySkill.content,
      safetyScan: { mode: "disabled" },
      markAsBuiltin: true,
    };

    try {
      const result = await lifecycle.run(request);

      expect(result.status).toBe("completed");
      const skillId = result.status === "completed" ? result.skill.id : "";
      expect(skillId).toBeTruthy();

      // The canonical bundle tree contains no variant-container pollution.
      const bundleDir = path.join(root, "data", "skills", skillId);
      expect(fs.existsSync(path.join(bundleDir, "manifest.json"))).toBe(true);
      const bundleEntries = fs.readdirSync(bundleDir);
      expect(bundleEntries).not.toContain(".prompthub");
      expect(bundleEntries).not.toContain("repo");

      // No persistent variant container remains: under canonical authority
      // the redirected container root may be created empty, but the staged
      // repo is consumed by the bundle publication and never left behind.
      const containerRoot = path.join(root, "cache", "skill-containers");
      const containerLeftovers = fs.existsSync(containerRoot)
        ? fs
            .readdirSync(containerRoot)
            .filter((name) => !name.startsWith("."))
        : [];
      expect(containerLeftovers).toEqual([]);

      // The package-lifecycle staging root left no operation temp dirs.
      const stagingDir = path.join(
        root,
        "operations",
        "skill-package-lifecycle",
      );
      const stagingLeftovers = fs.existsSync(stagingDir)
        ? fs.readdirSync(stagingDir).filter((name) => name.startsWith("op-"))
        : [];
      expect(stagingLeftovers).toEqual([]);

      // The installed row points at the hydrated workspace projection.
      const installed = db.getById(skillId);
      expect(installed?.local_repo_path).toContain("skill-workspaces");
      expect(
        fs.existsSync(path.join(installed!.local_repo_path!, "SKILL.md")),
      ).toBe(true);
    } finally {
      closeDatabase(rawDb);
    }
  }, 120_000);
});
