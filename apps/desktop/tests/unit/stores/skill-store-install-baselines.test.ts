import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { chatCompletion } from "../../../src/renderer/services/ai";
import { scheduleAllSaveSync } from "../../../src/renderer/services/webdav-save-sync";
import {
  getProjectScanPaths,
  useSkillStore,
} from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { buildSkillSourceId } from "@agentshub/shared/utils/skill-identity";
import { SKILL_PACKAGE_FINGERPRINT_ALGORITHM } from "@agentshub/shared/utils/skill-source-update";
import type { RegistrySkill } from "@agentshub/shared/types";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";

const resetSkillStore = () => {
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
  localStorage.clear();
};

function mockCompletedPackageOperation(
  skill: ReturnType<typeof createSkillFixture>,
) {
  const runPackageOperation = vi.fn().mockResolvedValue({
    status: "completed",
    operation: "install",
    skill,
  });
  (window as any).api.skill.runPackageOperation = runPackageOperation;
  return runPackageOperation;
}

function mockRemoteGitSnapshot(
  content: string,
  directoryFingerprint = "0".repeat(64),
) {
  const getRemoteGitPackageSnapshot = vi.fn().mockResolvedValue({
    content,
    directoryFingerprint,
  });
  (window as any).api.skill.getRemoteGitPackageSnapshot =
    getRemoteGitPackageSnapshot;
  return getRemoteGitPackageSnapshot;
}

describe("skill store", () => {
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
          fetchRemoteContentBytes: vi.fn(),
          saveSafetyReport: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  it("prefers install_name over registry slug when importing a registry skill", async () => {
    const installed = createSkillFixture({
      id: "skill-2",
      name: "find-skills",
      registry_slug: "vercel-labs-skills-find-skills",
    });
    const runPackageOperation = mockCompletedPackageOperation(installed);
    const getAll = vi.fn().mockResolvedValue([]);

    (window as any).api.skill.getAll = getAll;

    await useSkillStore.getState().installRegistrySkill({
      slug: "vercel-labs-skills-find-skills",
      install_name: "find-skills",
      name: "find-skills",
      description: "Community skill",
      category: "dev",
      author: "vercel-labs",
      source_url: "https://github.com/vercel-labs/skills",
      store_url: "https://skills.sh/vercel-labs/skills/find-skills",
      tags: ["search"],
      version: "1.0.0",
      content: "# Finding Skills",
      weekly_installs: "774.9K",
      compatibility: ["opencode", "codex"],
    });

    expect(runPackageOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "install",
        registrySkill: expect.objectContaining({
          install_name: "find-skills",
          slug: "vercel-labs-skills-find-skills",
        }),
      }),
    );
  });

  it("blocks installing official registry skills when only placeholder frontmatter is available", async () => {
    const create = vi.fn();
    const getRemoteGitPackageSnapshot = vi
      .fn()
      .mockRejectedValue(new Error("network down"));

    (window as any).api.skill.create = create;
    (window as any).api.skill.getRemoteGitPackageSnapshot =
      getRemoteGitPackageSnapshot;

    await expect(
      useSkillStore.getState().installRegistrySkill({
        slug: "pdf",
        name: "PDF Skill",
        description: "PDF helper",
        category: "office",
        author: "Anthropic",
        source_url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
        content_url:
          "https://raw.githubusercontent.com/anthropics/skills/main/skills/pdf/SKILL.md",
        tags: ["pdf"],
        version: "1.0.0",
        content: `---
name: pdf
description: Use this skill for PDF tasks.
---`,
        compatibility: ["claude"],
      }),
    ).rejects.toThrow(/full SKILL\.md/i);

    expect(create).not.toHaveBeenCalled();
  });

  it("uses the content hash as the baseline for raw content-url installs", async () => {
    const installedHash = "b".repeat(64);
    const runPackageOperation = mockCompletedPackageOperation(
      createSkillFixture({
        id: "skill-raw-url",
        name: "raw-url-skill",
        installed_content_hash: installedHash,
        installed_directory_fingerprint: installedHash,
        directory_fingerprint: installedHash,
        fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
      }),
    );
    const fetchRemoteContent = vi
      .fn()
      .mockResolvedValue("# Raw URL Skill\n\nCurrent\n");
    const getAll = vi.fn().mockResolvedValue([]);

    (window as any).api.skill.fetchRemoteContent = fetchRemoteContent;
    (window as any).api.skill.getAll = getAll;

    const result = await useSkillStore.getState().installRegistrySkill({
      slug: "raw-url-skill",
      source_id: "source-raw-url-skill",
      name: "Raw URL Skill",
      description: "Raw URL source",
      category: "general",
      author: "AgentsHub",
      source_url: "",
      content_url: "https://example.com/skills/raw-url/SKILL.md",
      directory_fingerprint: "stale-tree-fingerprint",
      tags: ["writing"],
      version: "1.0.0",
      content: "# Raw URL Skill\n",
    });

    expect(result?.status).toBe("installed");
    const installed = result?.status === "installed" ? result.skill : null;
    expect(runPackageOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        source: {
          kind: "content",
          sourceUrl: "https://example.com/skills/raw-url/SKILL.md",
          content: "# Raw URL Skill\n\nCurrent\n",
        },
      }),
    );
    expect(installed?.installed_content_hash).toBe(installedHash);
  });

  it("treats same-name variants with different source ids as separately installable", () => {
    useSkillStore.setState({
      skills: [
        createSkillFixture({
          id: "installed-main-writer",
          name: "writer",
          source_id: "source-main-writer",
          registry_slug: "writer",
        }),
      ],
      registrySkills: [
        {
          slug: "writer",
          name: "Writer",
          install_name: "writer",
          source_id: "source-main-writer",
          description: "Stable writer",
          category: "general",
          author: "AgentsHub",
          source_url: "https://github.com/example/skills/tree/main/writer",
          source_branch: "main",
          tags: ["writing"],
          version: "1.0.0",
          content: "# Writer\n\nMain\n",
        },
        {
          slug: "writer",
          name: "Writer",
          install_name: "writer",
          source_id: "source-dev-writer",
          description: "Dev writer",
          category: "general",
          author: "AgentsHub",
          source_url: "https://github.com/example/skills/tree/dev/writer",
          source_branch: "dev",
          tags: ["writing"],
          version: "1.1.0-beta",
          content: "# Writer\n\nDev\n",
        },
      ],
    });

    const { installed, recommended } = useSkillStore
      .getState()
      .getFilteredRegistrySkills();

    expect(installed.map((skill) => skill.source_id)).toEqual([
      "source-main-writer",
    ]);
    expect(recommended.map((skill) => skill.source_id)).toEqual([
      "source-dev-writer",
    ]);
  });

  it("updates a pristine registry skill after creating a version snapshot", async () => {
    const remoteContent = "# Writer\n\nRemote update\n";
    const fetchRemoteContent = vi.fn().mockResolvedValue(remoteContent);
    const versionCreate = vi.fn().mockResolvedValue({ id: "version-1" });
    const update = vi.fn().mockImplementation(async (_id, data) => ({
      ...createSkillFixture({ id: "skill-writer", name: "writer" }),
      ...data,
      id: "skill-writer",
      updated_at: 2,
    }));
    const originalHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash("# Writer\n\nOriginal\n");
    const remoteHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(remoteContent);
    mockRemoteGitSnapshot(remoteContent, remoteHash);

    const updatedSkill = createSkillFixture({
      id: "skill-writer",
      name: "writer",
      source_id: "source-writer-main",
      content: remoteContent,
      instructions: remoteContent,
      version: "1.1.0",
      installed_content_hash: remoteHash,
      installed_directory_fingerprint: remoteHash,
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
      installed_version: "1.1.0",
      source_binding_state: "bound",
    });
    const runPackageOperation = vi.fn().mockResolvedValue({
      status: "completed",
      operation: "update",
      skill: updatedSkill,
    });

    (window as any).api.skill.fetchRemoteContent = fetchRemoteContent;
    (window as any).api.skill.versionCreate = versionCreate;
    (window as any).api.skill.update = update;
    (window as any).api.skill.runPackageOperation = runPackageOperation;

    useSkillStore.setState({
      skills: [
        createSkillFixture({
          id: "skill-writer",
          name: "writer",
          source_id: "source-writer-main",
          registry_slug: "writer",
          content: "# Writer\n\nOriginal\n",
          instructions: "# Writer\n\nOriginal\n",
          installed_content_hash: originalHash,
          installed_version: "1.0.0",
        }),
      ],
      registrySkills: [
        {
          slug: "writer",
          source_id: "source-writer-main",
          name: "Writer",
          description: "Write better",
          category: "general",
          author: "AgentsHub",
          source_url: "https://github.com/example/skills/tree/main/writer",
          content_url:
            "https://raw.githubusercontent.com/example/skills/main/writer/SKILL.md",
          tags: ["writing"],
          version: "1.1.0",
          content: remoteContent,
        },
      ],
    });

    const result = await useSkillStore
      .getState()
      .updateRegistrySkill("source-writer-main");

    expect(result?.status).toBe("updated");
    expect(runPackageOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "update",
        skillId: "skill-writer",
        content: remoteContent,
        note: expect.stringContaining("Store update"),
      }),
    );
    expect(versionCreate).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("refreshes stale store update baselines when installed content is already current", async () => {
    const remoteContent = "# Writer\n\nAlready current\n";
    const update = vi.fn().mockImplementation(async (_id, data) => ({
      ...createSkillFixture({ id: "skill-writer", name: "writer" }),
      content: remoteContent,
      instructions: remoteContent,
      ...data,
      id: "skill-writer",
      updated_at: 2,
    }));

    (window as any).api.skill.update = update;

    const staleHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash("# Writer\n\nOlder baseline\n");
    const currentHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(remoteContent);
    mockRemoteGitSnapshot(remoteContent, currentHash);
    const registrySkill: RegistrySkill = {
      slug: "writer",
      source_id: "source-writer-main",
      name: "Writer",
      description: "Write better",
      category: "general" as const,
      author: "AgentsHub",
      source_url: "https://github.com/example/skills/tree/main/writer",
      content_url:
        "https://raw.githubusercontent.com/example/skills/main/writer/SKILL.md",
      tags: ["writing"],
      version: "0.5.9-beta.1",
      content: remoteContent,
    };

    useSkillStore.setState({
      skills: [
        createSkillFixture({
          id: "skill-writer",
          name: "writer",
          source_id: "source-writer-main",
          registry_slug: "writer",
          content: remoteContent,
          instructions: remoteContent,
          installed_content_hash: staleHash,
          installed_version: "0.5.9-beta1",
        }),
      ],
      registrySkills: [registrySkill],
    });

    const result = await useSkillStore
      .getState()
      .getRegistrySkillUpdateStatus(registrySkill);

    expect(result.status).toBe("up-to-date");
    expect(update).toHaveBeenCalledWith(
      "skill-writer",
      expect.objectContaining({
        installed_content_hash: currentHash,
        installed_directory_fingerprint: currentHash,
        fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
        installed_version: "0.5.9-beta.1",
        source_binding_state: "bound",
        source_last_checked_at: expect.any(Number),
        source_last_error: null,
      }),
    );
  });

  it("checks raw content-url sources as single-file packages instead of trusting stale registry package fingerprints", async () => {
    const remoteContent = "# Raw URL Skill\n\nCurrent\n";
    const contentHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(remoteContent);
    const contentUrl = "https://example.com/skills/raw-url/SKILL.md";
    const fetchRemoteContent = vi.fn().mockResolvedValue(remoteContent);
    (window as any).api.skill.fetchRemoteContent = fetchRemoteContent;

    const registrySkill = {
      slug: "raw-url-skill",
      name: "Raw URL Skill",
      install_name: "raw-url-skill",
      source_id: "source-raw-url-skill",
      source_url: "",
      content_url: contentUrl,
      directory_fingerprint: "stale-registry-package-fingerprint",
      description: "Raw URL source",
      category: "general",
      author: "Example",
      version: "1.0.0",
      content: "# Raw URL Skill\n\nCached\n",
      tags: ["general"],
    };

    useSkillStore.setState({
      skills: [
        createSkillFixture({
          id: "skill-raw-url",
          name: "raw-url-skill",
          source_id: "source-raw-url-skill",
          content_url: contentUrl,
          content: remoteContent,
          instructions: remoteContent,
          installed_content_hash: contentHash,
          directory_fingerprint: contentHash,
          installed_directory_fingerprint: contentHash,
          fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
        }),
      ],
      registrySkills: [registrySkill],
    });

    const check = await useSkillStore
      .getState()
      .getRegistrySkillUpdateStatus(registrySkill);

    expect(check.status).toBe("up-to-date");
    expect(check.remoteDirectoryFingerprint).toBe(contentHash);
    expect(check.remote?.directoryFingerprint).toBe(contentHash);
    expect(fetchRemoteContent).toHaveBeenCalledWith(contentUrl);
  });
});
