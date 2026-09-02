import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { SKILL_PACKAGE_FINGERPRINT_ALGORITHM } from "@agentshub/shared/utils/skill-source-update";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";
import { resetSkillStore } from "./skill-store-source-helpers";

describe("skill store agent and local sources", () => {
  beforeEach(() => {
    resetSkillStore();
    useSettingsStore.setState({
      aiProvider: "openai",
      aiApiKey: "test-key",
      aiApiUrl: "https://example.com/v1",
      aiModel: "gpt-4o-mini",
      aiModels: [],
      scenarioModelDefaults: {},
      translationMode: "full",
    });
    installWindowMocks({
      api: {
        skill: {
          getAll: vi.fn(),
          update: vi.fn(),
          writeLocalFile: vi.fn(),
          writeLocalFileBufferByPath: vi.fn(),
          getRepoPath: vi.fn(),
          getRemoteGitPackageFingerprint: vi.fn(),
          getRemoteGitPackageSnapshot: vi.fn(),
          fetchRemoteContentBytes: vi.fn(),
          saveSafetyReport: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  it("checks a copied Agent import against its original local source", async () => {
    const sourceDirectory = "/Users/me/.claude/skills/local-writer";
    const managedDirectory =
      "/Users/me/Library/Application Support/AgentsHub/data/skills/local-writer/repo";
    const baselineContent = "# Local Writer\n\nOriginal\n";
    const sourceContent = "# Local Writer\n\nChanged in Claude\n";
    const baselineHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(baselineContent);
    const installedSkill = createSkillFixture({
      id: "skill-local-writer",
      name: "local-writer",
      source_url: sourceDirectory,
      local_repo_path: managedDirectory,
      content: baselineContent,
      instructions: baselineContent,
      installed_content_hash: baselineHash,
      directory_fingerprint: "a".repeat(64),
      installed_directory_fingerprint: "a".repeat(64),
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    (window as any).api.skill.syncFromRepo = vi
      .fn()
      .mockResolvedValue(installedSkill);
    (window as any).api.skill.getLocalPackageSnapshot = vi
      .fn()
      .mockResolvedValue({
        content: sourceContent,
        directoryFingerprint: "b".repeat(64),
      });
    useSkillStore.setState({
      skills: [installedSkill],
      registrySkills: [],
      remoteStoreEntries: {},
    });

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(installedSkill.id);

    expect(check).toMatchObject({
      status: "update-available",
      installedSkill: expect.objectContaining({
        local_repo_path: managedDirectory,
      }),
      registrySkill: expect.objectContaining({
        source_url: sourceDirectory,
      }),
    });
    expect(
      (window as any).api.skill.getLocalPackageSnapshot,
    ).toHaveBeenCalledWith(sourceDirectory);
  });

  it("updates a copied Agent import from the changed local source directory", async () => {
    const sourceDirectory = "/Users/me/.codex/skills/local-writer";
    const managedDirectory =
      "/Users/me/Library/Application Support/AgentsHub/data/skills/local-writer/repo";
    const baselineContent = "# Local Writer\n\nOriginal\n";
    const sourceContent = "# Local Writer\n\nChanged in Codex\n";
    const baselineHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(baselineContent);
    const installedSkill = createSkillFixture({
      id: "skill-local-writer",
      name: "local-writer",
      source_url: sourceDirectory,
      local_repo_path: managedDirectory,
      content: baselineContent,
      instructions: baselineContent,
      installed_content_hash: baselineHash,
      installed_version: "1.0.0",
      version: "1.0.0",
      directory_fingerprint: "a".repeat(64),
      installed_directory_fingerprint: "a".repeat(64),
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    const updatedSkill = {
      ...installedSkill,
      content: sourceContent,
      instructions: sourceContent,
      version: "1.1.0",
      installed_version: "1.1.0",
    };
    (window as any).api.skill.syncFromRepo = vi
      .fn()
      .mockResolvedValue(installedSkill);
    (window as any).api.skill.getLocalPackageSnapshot = vi
      .fn()
      .mockResolvedValue({
        content: sourceContent,
        directoryFingerprint: "b".repeat(64),
      });
    const runPackageOperation = vi.fn().mockResolvedValue({
      status: "completed",
      operation: "update",
      skill: updatedSkill,
    });
    (window as any).api.skill.runPackageOperation = runPackageOperation;
    useSkillStore.setState({
      skills: [installedSkill],
      registrySkills: [],
      remoteStoreEntries: {},
    });

    const result = await useSkillStore
      .getState()
      .updateInstalledSkillFromSource(installedSkill.id);

    expect(result).toMatchObject({ status: "updated" });
    expect(runPackageOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "update",
        skillId: installedSkill.id,
        source: {
          kind: "local-directory",
          directory: sourceDirectory,
        },
      }),
    );
  });

  it("checks a private Gitea source through one Git snapshot instead of raw HTTP", async () => {
    const sourceUrl =
      "http://192.168.10.20/team/skills/src/branch/main/tools/writer";
    const contentUrl =
      "http://192.168.10.20/team/skills/raw/branch/main/tools/writer/SKILL.md";
    const baselineContent = "# Writer\n\nOriginal\n";
    const remoteContent = "# Writer\n\nUpdated in Gitea\n";
    const baselineHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(baselineContent);
    const installedSkill = createSkillFixture({
      id: "skill-private-gitea-writer",
      name: "writer",
      source_id: "source-private-gitea-writer",
      source_url: sourceUrl,
      content_url: contentUrl,
      local_repo_path: "/managed/writer/repo",
      content: baselineContent,
      instructions: baselineContent,
      installed_content_hash: baselineHash,
      directory_fingerprint: "a".repeat(64),
      installed_directory_fingerprint: "a".repeat(64),
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    const fetchRemoteContent = vi
      .fn()
      .mockRejectedValue(
        new Error("Access to internal network addresses is not allowed"),
      );
    const getRemoteGitPackageSnapshot = vi.fn().mockResolvedValue({
      content: remoteContent,
      directoryFingerprint: "b".repeat(64),
    });
    (window as any).api.skill.fetchRemoteContent = fetchRemoteContent;
    (window as any).api.skill.getRemoteGitPackageSnapshot =
      getRemoteGitPackageSnapshot;
    (window as any).api.skill.syncFromRepo = vi
      .fn()
      .mockResolvedValue(installedSkill);
    useSkillStore.setState({
      skills: [installedSkill],
      registrySkills: [],
      remoteStoreEntries: {},
    });

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(installedSkill.id);

    expect(check).toMatchObject({
      status: "update-available",
      remoteContent,
      remoteDirectoryFingerprint: "b".repeat(64),
    });
    expect(getRemoteGitPackageSnapshot).toHaveBeenCalledWith({
      repoUrl: "http://192.168.10.20/team/skills",
      branch: "main",
      directory: "tools/writer",
    });
    expect(fetchRemoteContent).not.toHaveBeenCalled();
    expect(
      (window as any).api.skill.getRemoteGitPackageFingerprint,
    ).not.toHaveBeenCalled();
  });
});
