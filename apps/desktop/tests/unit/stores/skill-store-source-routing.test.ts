import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { resolveRemoteRegistryDirectoryFingerprint } from "../../../src/renderer/stores/skill/skill-source-update-workflow";
import { SKILL_PACKAGE_FINGERPRINT_ALGORITHM } from "@agentshub/shared/utils/skill-source-update";
import type { RegistrySkill } from "@agentshub/shared/types";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";

function resetStores(): void {
  useSkillStore.setState({
    skills: [],
    selectedSkillId: null,
    isLoading: false,
    error: null,
    viewMode: "gallery",
    searchQuery: "",
    filterType: "all",
    filterTags: [],
    deployedSkillNames: new Set<string>(),
    storeView: "my-skills",
    registrySkills: [],
    isLoadingRegistry: false,
    storeCategory: "all",
    storeSearchQuery: "",
    selectedRegistrySlug: null,
    customStoreSources: [],
    selectedStoreSourceId: "official",
    remoteStoreEntries: {},
    pendingPluginChildDeploySkillIds: [],
    translationCache: {},
  });
  useSettingsStore.setState({
    aiProvider: "openai",
    aiApiKey: "test-key",
    aiApiUrl: "https://example.com/v1",
    aiModel: "gpt-4o-mini",
    aiModels: [],
    scenarioModelDefaults: {},
    translationMode: "full",
  });
  localStorage.clear();
}

function createRemoteCandidate(
  overrides: Partial<RegistrySkill>,
): RegistrySkill {
  return {
    slug: "writer",
    source_id: "source-writer",
    name: "Writer",
    description: "Write better",
    category: "general",
    author: "AgentsHub",
    source_url: "https://gitea.example.com/team/skills/tree/main/writer",
    content_url:
      "https://gitea.example.com/team/skills/raw/branch/main/writer/SKILL.md",
    tags: ["writing"],
    version: "1.1.0",
    content: "# Writer\n",
    ...overrides,
  };
}

describe("skill source transport routing", () => {
  beforeEach(() => {
    resetStores();
    installWindowMocks({
      api: {
        skill: {
          getAll: vi.fn(),
          update: vi.fn(),
          getRemoteGitPackageFingerprint: vi.fn(),
          getRemoteGitPackageSnapshot: vi.fn(),
          getRemoteZipPackageSnapshot: vi.fn(),
          getLocalPackageSnapshot: vi.fn(),
          fetchRemoteContent: vi.fn(),
          readLocalFileByPath: vi.fn(),
          getLocalPackageFingerprint: vi.fn(),
        },
      },
    });
  });

  it("keeps a copied local source authoritative over a colliding remote catalog entry", async () => {
    const sourceDirectory = "/Users/me/.claude/skills/writer";
    const baselineContent = "# Writer\n\nOriginal\n";
    const localContent = "# Writer\n\nUpdated locally\n";
    const baselineHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(baselineContent);
    const installedSkill = createSkillFixture({
      id: "skill-local-writer",
      name: "writer",
      source_id: "source-writer",
      source_url: sourceDirectory,
      local_repo_path: "/managed/writer/repo",
      content: baselineContent,
      instructions: baselineContent,
      installed_content_hash: baselineHash,
      directory_fingerprint: "a".repeat(64),
      installed_directory_fingerprint: "a".repeat(64),
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    const getLocalPackageSnapshot = vi.fn().mockResolvedValue({
      content: localContent,
      directoryFingerprint: "b".repeat(64),
    });
    const readLocalFileByPath = vi.fn();
    const getLocalPackageFingerprint = vi.fn();
    (window as any).api.skill.getLocalPackageSnapshot = getLocalPackageSnapshot;
    const getRemoteGitPackageSnapshot = vi.fn();
    (window as any).api.skill.readLocalFileByPath = readLocalFileByPath;
    (window as any).api.skill.getLocalPackageFingerprint =
      getLocalPackageFingerprint;
    (window as any).api.skill.getRemoteGitPackageSnapshot =
      getRemoteGitPackageSnapshot;
    (window as any).api.skill.syncFromRepo = vi
      .fn()
      .mockResolvedValue(installedSkill);
    useSkillStore.setState({
      skills: [installedSkill],
      registrySkills: [createRemoteCandidate({})],
    });

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(installedSkill.id);

    expect(check).toMatchObject({
      status: "update-available",
      registrySkill: { source_url: sourceDirectory },
      remoteContent: localContent,
    });
    expect(getLocalPackageSnapshot).toHaveBeenCalledWith(sourceDirectory);
    expect(readLocalFileByPath).not.toHaveBeenCalled();
    expect(getLocalPackageFingerprint).not.toHaveBeenCalled();
    expect(getRemoteGitPackageSnapshot).not.toHaveBeenCalled();
  });

  it("checks a ZIP-backed source from the extracted package snapshot", async () => {
    const baselineContent = "# Zip Writer\n\nOriginal\n";
    const remoteContent = "# Zip Writer\n\nUpdated package\n";
    const baselineHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(baselineContent);
    const installedSkill = createSkillFixture({
      id: "skill-zip-writer",
      name: "zip-writer",
      source_id: "source-zip-writer",
      source_url: "https://store.example.com/zip-writer",
      content_url: "https://store.example.com/zip-writer/SKILL.md",
      local_repo_path: "/managed/zip-writer/repo",
      content: baselineContent,
      instructions: baselineContent,
      installed_content_hash: baselineHash,
      directory_fingerprint: "a".repeat(64),
      installed_directory_fingerprint: "a".repeat(64),
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    const getRemoteZipPackageSnapshot = vi.fn().mockResolvedValue({
      content: remoteContent,
      directoryFingerprint: "b".repeat(64),
    });
    const fetchRemoteContent = vi.fn();
    (window as any).api.skill.getRemoteZipPackageSnapshot =
      getRemoteZipPackageSnapshot;
    (window as any).api.skill.fetchRemoteContent = fetchRemoteContent;
    (window as any).api.skill.syncFromRepo = vi
      .fn()
      .mockResolvedValue(installedSkill);
    useSkillStore.setState({
      skills: [installedSkill],
      registrySkills: [
        createRemoteCandidate({
          slug: "zip-writer",
          source_id: "source-zip-writer",
          name: "Zip Writer",
          source_url: "https://store.example.com/zip-writer",
          content_url: "https://store.example.com/zip-writer/SKILL.md",
          package_url: "https://downloads.example.com/zip-writer.zip",
          content: baselineContent,
        }),
      ],
    });

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(installedSkill.id);

    expect(check).toMatchObject({
      status: "update-available",
      remoteContent,
      remoteDirectoryFingerprint: "b".repeat(64),
    });
    expect(getRemoteZipPackageSnapshot).toHaveBeenCalledWith({
      zipUrl: "https://downloads.example.com/zip-writer.zip",
    });
    expect(fetchRemoteContent).not.toHaveBeenCalled();
  });
});
