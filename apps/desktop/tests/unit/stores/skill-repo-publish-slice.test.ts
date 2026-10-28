import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));
vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { installWindowMocks } from "../../helpers/window";
import type { Skill } from "@agentshub/shared/types";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: "skill-1",
    name: "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    content: "# writer",
    ...overrides,
  } as Skill;
}

function resetStore(skill: Skill | null = null) {
  useSkillStore.setState({
    skills: skill ? [skill] : [],
    selectedSkillId: null,
    isLoading: false,
    error: null,
    viewMode: "list",
    searchQuery: "",
    filterType: "all",
    filterTags: [],
    filterAuthor: null,
    deployedSkillNames: new Set<string>(),
    storeView: "my-repos",
    registrySkills: [],
    isLoadingRegistry: false,
    skillUpdateStatuses: {},
    isCheckingAllUpdates: false,
    lastBulkCheckAt: null,
    storeCategory: "all",
    storeSearchQuery: "",
    selectedRegistrySlug: null,
    customStoreSources: [],
    selectedStoreSourceId: "official",
    remoteStoreEntries: {},
    pendingPluginChildDeploySkillIds: [],
    translationCache: {},
    repoPublishInFlight: {},
  });
}

describe("skill repo publish slice", () => {
  let updateSkill: ReturnType<typeof vi.fn>;
  let syncSkillFromRepo: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
    updateSkill = vi.fn(async (_id: string, data: Record<string, unknown>) => {
      useSkillStore.setState(data as never);
      return makeSkill();
    });
    syncSkillFromRepo = vi.fn().mockResolvedValue(makeSkill());
    useSkillStore.setState({
      updateSkill: updateSkill as never,
      syncSkillFromRepo: syncSkillFromRepo as never,
      skillUpdateStatuses: { "skill-1": { status: "local-modified" } as never },
    });
  });

  it("previews the publish diff through the preload bridge", async () => {
    const preview = {
      skillId: "skill-1",
      repositoryUrl: "https://github.com/YZhu/Skills",
      branch: "main",
      directory: "skills/writer",
      baseCommitSha: "abc",
      upToDate: false,
      changes: [{ path: "SKILL.md", status: "modified" }],
    };
    const previewMock = vi.fn().mockResolvedValue(preview);
    installWindowMocks({
      api: { skill: { previewRepoPublish: previewMock } },
    });
    const result = await useSkillStore.getState().previewSkillRepoPublish("skill-1");
    expect(result).toEqual(preview);
    expect(previewMock).toHaveBeenCalledWith({ skillId: "skill-1" });
  });

  it("publishes, realigns the baseline and clears the cached status", async () => {
    const getRepoPath = vi.fn().mockResolvedValue("/managed/writer");
    const getLocalPackageSnapshot = vi
      .fn()
      .mockResolvedValue({ directoryFingerprint: "local-fp" });
    const publishMock = vi.fn().mockResolvedValue({
      skillId: "skill-1",
      commitSha: "deadbeef",
      branch: "main",
      pushed: true,
    });
    installWindowMocks({
      api: {
        skill: {
          publishSkillToRepo: publishMock,
          getRepoPath,
          getLocalPackageSnapshot,
        },
      },
    });

    const result = await useSkillStore
      .getState()
      .publishSkillToRepo("skill-1", { message: "sync", requestId: "req-9" });

    expect(result).toMatchObject({ pushed: true, commitSha: "deadbeef" });
    expect(publishMock).toHaveBeenCalledWith({
      skillId: "skill-1",
      message: "sync",
      requestId: "req-9",
    });
    expect(syncSkillFromRepo).toHaveBeenCalledWith("skill-1");
    expect(updateSkill).toHaveBeenCalledTimes(1);
    const [_skillId, baseline] = updateSkill.mock.calls[0];
    expect(baseline.installed_content_hash).toEqual(expect.any(String));
    expect(baseline.installed_directory_fingerprint).toBe("local-fp");
    expect(baseline.source_last_error).toBeNull();
    expect(baseline.source_binding_state).toBe("bound");
    expect(
      useSkillStore.getState().skillUpdateStatuses["skill-1"],
    ).toBeUndefined();
    expect(useSkillStore.getState().repoPublishInFlight).toEqual({});
  });

  it("keeps the in-flight flag while publishing and clears it afterwards", async () => {
    let resolvePublish: (value: unknown) => void = () => {};
    const publishMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    installWindowMocks({
      api: {
        skill: {
          publishSkillToRepo: publishMock,
          getRepoPath: vi.fn(),
          getLocalPackageSnapshot: vi.fn(),
        },
      },
    });
    const pending = useSkillStore
      .getState()
      .publishSkillToRepo("skill-1", {});
    expect(useSkillStore.getState().repoPublishInFlight).toEqual({
      "skill-1": true,
    });
    resolvePublish({
      skillId: "skill-1",
      commitSha: "sha",
      branch: "main",
      pushed: false,
    });
    const result = await pending;
    expect(result.pushed).toBe(false);
    expect(useSkillStore.getState().repoPublishInFlight).toEqual({});
    // Nothing pushed → no baseline realignment.
    expect(syncSkillFromRepo).not.toHaveBeenCalled();
    expect(updateSkill).not.toHaveBeenCalled();
  });

  it("clears the in-flight flag when the publish fails", async () => {
    const publishMock = vi
      .fn()
      .mockRejectedValue(new Error("[NON_FAST_FORWARD] rejected"));
    installWindowMocks({
      api: { skill: { publishSkillToRepo: publishMock } },
    });
    await expect(
      useSkillStore.getState().publishSkillToRepo("skill-1", {}),
    ).rejects.toThrowError(/rejected/);
    expect(useSkillStore.getState().repoPublishInFlight).toEqual({});
  });
});
