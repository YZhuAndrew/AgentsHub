import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import {
  getInstalledSourceCheckCacheSizeForTests,
  INSTALLED_SOURCE_CHECK_REUSE_TTL_MS,
  resetInstalledSourceCheckCacheForTests,
} from "../../../src/renderer/stores/skill/skill-registry-actions";
import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { SKILL_PACKAGE_FINGERPRINT_ALGORITHM } from "@agentshub/shared/utils/skill-source-update";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";

const localContent = "# Package Writer\n\nOriginal package.\n";
const remoteContent = "# Package Writer\n\nRemote package update.\n";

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
    operation: "update",
    skill,
  });
  (window as any).api.skill.runPackageOperation = runPackageOperation;
  return runPackageOperation;
}

function mockRemoteGitSnapshot() {
  const getRemoteGitPackageSnapshot = vi.fn().mockResolvedValue({
    content: remoteContent,
    directoryFingerprint: "package-fingerprint-v2",
  });
  (window as any).api.skill.getRemoteGitPackageSnapshot =
    getRemoteGitPackageSnapshot;
  return getRemoteGitPackageSnapshot;
}

async function seedInstalledSkillWithRemoteUpdate(overrides?: {
  updated_at?: number;
}) {
  const installedHash = await useSkillStore
    .getState()
    .computeRegistrySkillHash(localContent);
  const update = vi.fn().mockImplementation((_id: string, data: unknown) =>
    Promise.resolve(
      createSkillFixture({
        id: "skill-package-writer",
        name: "package-writer",
        ...data,
      }),
    ),
  );
  (window as any).api.skill.update = update;
  const runPackageOperation = mockCompletedPackageOperation(
    createSkillFixture({
      id: "skill-package-writer",
      name: "package-writer",
      source_id: "source-package-writer",
      registry_slug: "package-writer",
      content: remoteContent,
      instructions: remoteContent,
      updated_at: overrides?.updated_at ?? 1_000,
    }),
  );
  const snapshot = mockRemoteGitSnapshot();

  useSkillStore.setState({
    skills: [
      createSkillFixture({
        id: "skill-package-writer",
        name: "package-writer",
        source_id: "source-package-writer",
        registry_slug: "package-writer",
        source_url:
          "https://github.com/example/skills/tree/main/skills/package-writer",
        source_branch: "main",
        source_directory: "skills/package-writer",
        canonical_skill_path: "skills/package-writer/SKILL.md",
        directory_fingerprint: "package-fingerprint-v1",
        installed_directory_fingerprint: "package-fingerprint-v1",
        fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
        content_url:
          "https://raw.githubusercontent.com/example/skills/main/skills/package-writer/SKILL.md",
        content: localContent,
        instructions: localContent,
        installed_content_hash: installedHash,
        installed_version: "1.0.0",
        ...(overrides?.updated_at !== undefined
          ? { updated_at: overrides.updated_at }
          : {}),
      }),
    ],
    registrySkills: [
      {
        slug: "package-writer",
        source_id: "source-package-writer",
        name: "Package Writer",
        description: "Package writer",
        category: "general",
        author: "AgentsHub",
        source_url:
          "https://github.com/example/skills/tree/main/skills/package-writer",
        source_branch: "main",
        source_directory: "skills/package-writer",
        canonical_skill_path: "skills/package-writer/SKILL.md",
        directory_fingerprint: "package-fingerprint-v2",
        content_url:
          "https://raw.githubusercontent.com/example/skills/main/skills/package-writer/SKILL.md",
        tags: ["writing"],
        version: "1.1.0",
        content: remoteContent,
      },
    ],
  });
  return { runPackageOperation, snapshot };
}

describe("installed source update check reuse", () => {
  beforeEach(() => {
    resetSkillStore();
    resetInstalledSourceCheckCacheForTests();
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

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reuses the reviewed check for the apply without re-resolving the remote", async () => {
    const { runPackageOperation, snapshot } =
      await seedInstalledSkillWithRemoteUpdate();
    const store = useSkillStore.getState();

    await store.getInstalledSkillSourceUpdateStatus("skill-package-writer", {
      requestId: "req-check",
    });
    expect(snapshot).toHaveBeenCalledTimes(1);

    const result = await store.updateInstalledSkillFromSource(
      "skill-package-writer",
    );
    expect(result?.status).toBe("updated");
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(runPackageOperation).toHaveBeenCalledTimes(1);
    expect(runPackageOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "update",
        skillId: "skill-package-writer",
      }),
    );
  });

  it("clears the cached check after a successful update", async () => {
    const { snapshot } = await seedInstalledSkillWithRemoteUpdate();
    const store = useSkillStore.getState();
    await store.getInstalledSkillSourceUpdateStatus("skill-package-writer");
    await store.updateInstalledSkillFromSource("skill-package-writer");
    expect(getInstalledSourceCheckCacheSizeForTests()).toBe(0);

    await store.updateInstalledSkillFromSource("skill-package-writer");
    expect(snapshot).toHaveBeenCalledTimes(2);
  });

  it("invalidates the cached check when the local skill row changed", async () => {
    const { snapshot } = await seedInstalledSkillWithRemoteUpdate();
    const store = useSkillStore.getState();
    await store.getInstalledSkillSourceUpdateStatus("skill-package-writer");
    expect(snapshot).toHaveBeenCalledTimes(1);

    useSkillStore.setState((state) => ({
      skills: state.skills.map((skill) =>
        skill.id === "skill-package-writer"
          ? { ...skill, updated_at: skill.updated_at + 5_000 }
          : skill,
      ),
    }));

    await store.updateInstalledSkillFromSource("skill-package-writer");
    expect(snapshot).toHaveBeenCalledTimes(2);
  });

  it("treats the cached check as stale once the reuse ttl elapses", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { snapshot } = await seedInstalledSkillWithRemoteUpdate();
    const store = useSkillStore.getState();
    await store.getInstalledSkillSourceUpdateStatus("skill-package-writer");
    expect(snapshot).toHaveBeenCalledTimes(1);

    vi.setSystemTime(1_000_000 + INSTALLED_SOURCE_CHECK_REUSE_TTL_MS + 1);
    await store.updateInstalledSkillFromSource("skill-package-writer");
    expect(snapshot).toHaveBeenCalledTimes(2);
  });

  it("passes the apply requestId to a miss-path recheck so progress stays visible", async () => {
    const { snapshot } = await seedInstalledSkillWithRemoteUpdate();
    await useSkillStore
      .getState()
      .updateInstalledSkillFromSource("skill-package-writer", {
        requestId: "req-apply-9",
      });
    expect(snapshot).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "req-apply-9" }),
    );
  });

  it("drops the stale bulk-check status after a successful update", async () => {
    await seedInstalledSkillWithRemoteUpdate();
    useSkillStore.setState({
      skillUpdateStatuses: {
        "skill-package-writer": { status: "update-available" } as never,
      },
      lastBulkCheckAt: 123,
    });

    await useSkillStore
      .getState()
      .updateInstalledSkillFromSource("skill-package-writer");

    expect(
      useSkillStore.getState().skillUpdateStatuses["skill-package-writer"],
    ).toBeUndefined();
  });

  it("drops the stale bulk-check status when the fresh check says up-to-date", async () => {
    // Remote snapshot identical to the local package -> fresh check resolves
    // "up-to-date"; the recorded "update-available" entry is stale either way.
    const getRemoteGitPackageSnapshot = vi.fn().mockResolvedValue({
      content: localContent,
      directoryFingerprint: "package-fingerprint-v1",
    });
    (window as any).api.skill.getRemoteGitPackageSnapshot =
      getRemoteGitPackageSnapshot;
    mockCompletedPackageOperation(
      createSkillFixture({
        id: "skill-package-writer",
        name: "package-writer",
      }),
    );
    const installedHash = await useSkillStore
      .getState()
      .computeRegistrySkillHash(localContent);
    useSkillStore.setState({
      skills: [
        createSkillFixture({
          id: "skill-package-writer",
          name: "package-writer",
          source_id: "source-package-writer",
          registry_slug: "package-writer",
          source_url:
            "https://github.com/example/skills/tree/main/skills/package-writer",
          source_branch: "main",
          source_directory: "skills/package-writer",
          canonical_skill_path: "skills/package-writer/SKILL.md",
          directory_fingerprint: "package-fingerprint-v1",
          installed_directory_fingerprint: "package-fingerprint-v1",
          fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
          content_url:
            "https://raw.githubusercontent.com/example/skills/main/skills/package-writer/SKILL.md",
          content: localContent,
          instructions: localContent,
          installed_content_hash: installedHash,
          installed_version: "1.0.0",
        }),
      ],
      skillUpdateStatuses: {
        "skill-package-writer": { status: "update-available" } as never,
      },
    });

    const result = await useSkillStore
      .getState()
      .updateInstalledSkillFromSource("skill-package-writer");
    expect(result?.status).toBe("up-to-date");
    expect(
      useSkillStore.getState().skillUpdateStatuses["skill-package-writer"],
    ).toBeUndefined();
  });

  it("keeps the recorded status when the update does not succeed", async () => {
    await seedInstalledSkillWithRemoteUpdate();
    useSkillStore.setState({
      skillUpdateStatuses: {
        "skill-package-writer": { status: "update-available" } as never,
      },
    });
    (window as any).api.skill.runPackageOperation = vi
      .fn()
      .mockRejectedValue(new Error("update crashed"));

    await expect(
      useSkillStore
        .getState()
        .updateInstalledSkillFromSource("skill-package-writer"),
    ).rejects.toThrow("update crashed");

    expect(
      useSkillStore.getState().skillUpdateStatuses["skill-package-writer"],
    ).toBeDefined();
  });

  it("uses the remote frontmatter version as the check's target version", async () => {
    await seedInstalledSkillWithRemoteUpdate();
    // The registry listing advertises a stale version; the actual remote
    // package frontmatter says 1.2.0 and must win.
    useSkillStore.setState((state) => ({
      registrySkills: state.registrySkills.map((skill) => ({
        ...skill,
        version: "9.9.9",
      })),
    }));
    const remoteWithVersion = [
      "---",
      "name: package-writer",
      "version: 1.2.0",
      "---",
      "",
      "# Package Writer",
      "",
      "Remote package update.",
      "",
    ].join("\n");
    (window as any).api.skill.getRemoteGitPackageSnapshot = vi
      .fn()
      .mockResolvedValue({
        content: remoteWithVersion,
        directoryFingerprint: "package-fingerprint-v2",
      });

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus("skill-package-writer");

    // The advertised listing version must not win over the actual remote
    // package frontmatter: the update will write the frontmatter version.
    expect(check?.registrySkill.version).toBe("1.2.0");
  });

  it("does not write the source placeholder into installed_version on refresh", async () => {
    // Up-to-date check with NO registry listing match: the candidate
    // registrySkill carries the "source" sentinel version (no frontmatter
    // version in the remote content). The baseline refresh must not
    // persist it.
    await seedInstalledSkillWithRemoteUpdate();
    useSkillStore.setState({ registrySkills: [] });
    (window as any).api.skill.getRemoteGitPackageSnapshot = vi
      .fn()
      .mockResolvedValue({
        content: localContent,
        directoryFingerprint: "package-fingerprint-v1",
      });

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus("skill-package-writer");
    expect(check?.status).toBe("up-to-date");
    expect(check?.registrySkill.version).toBe("source");

    const skill = useSkillStore
      .getState()
      .skills.find((item) => item.id === "skill-package-writer");
    expect(skill?.installed_version).toBe("1.0.0");
  });
});
