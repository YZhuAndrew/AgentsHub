import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));
vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import type { Skill } from "@agentshub/shared/types";
import { installWindowMocks } from "../../helpers/window";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "skill-1",
    name: overrides.name ?? "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

function makeCheck(status: string) {
  return { status, skillId: "s", registrySkill: { slug: "s" } } as never;
}

function resetStore(skills: Skill[] = []) {
  useSkillStore.setState({
    skills,
    selectedSkillId: null,
    isLoading: false,
    error: null,
    viewMode: "list",
    searchQuery: "",
    filterType: "all",
    filterTags: [],
    filterAuthor: null,
    deployedSkillNames: new Set<string>(),
    storeView: "my-skills",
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
  });
}

describe("skill store batchUpdateSelectedSkills", () => {
  beforeEach(() => {
    installWindowMocks();
    localStorage.clear();
    resetStore();
  });

  it("classifies per-item results and keeps the legacy succeeded/failed shape", async () => {
    resetStore([
      makeSkill({ id: "s1", name: "alpha" }),
      makeSkill({ id: "s2", name: "beta" }),
      makeSkill({ id: "s3", name: "gamma" }),
      makeSkill({ id: "s4", name: "delta" }),
      makeSkill({ id: "s5", name: "epsilon" }),
    ]);
    const results: Record<string, unknown> = {
      s1: { status: "updated", skill: makeSkill({ id: "s1" }), check: makeCheck("update-available") },
      s2: { status: "conflict", check: makeCheck("conflict") },
      s3: {
        status: "safety-review-required",
        check: makeCheck("update-available"),
        review: { level: "warn" },
      },
      // s4 throws, s5 resolves null (no source).
    };
    const updateInstalledSkillFromSource = vi.fn(async (skillId: string) => {
      if (skillId === "s4") throw new Error("clone timeout");
      return (results[skillId] ?? null) as never;
    });
    useSkillStore.setState({ updateInstalledSkillFromSource });

    const summary = await useSkillStore
      .getState()
      .batchUpdateSelectedSkills(["s1", "s2", "s3", "s4", "s5"]);

    expect(summary.succeeded).toEqual(["s1"]);
    // Legacy shape: anything not "updated" lands in failed.
    expect(summary.failed).toEqual(["s2", "s3", "s4", "s5"]);

    const byId = new Map(summary.itemResults.map((item) => [item.skillId, item]));
    expect(byId.get("s1")).toMatchObject({ skillName: "alpha", status: "updated" });
    expect(byId.get("s2")).toMatchObject({ skillName: "beta", status: "conflict" });
    expect(byId.get("s3")).toMatchObject({
      skillName: "gamma",
      status: "safety-review-required",
    });
    expect(byId.get("s4")).toMatchObject({
      skillName: "delta",
      status: "failed",
      reason: "clone timeout",
    });
    expect(byId.get("s5")?.status).toBe("failed");
    expect(typeof byId.get("s5")?.reason).toBe("string");
  });

  it("forwards overwriteLocalChanges and a distinct requestId per item", async () => {
    resetStore([
      makeSkill({ id: "s1", name: "alpha" }),
      makeSkill({ id: "s2", name: "beta" }),
    ]);
    const updateInstalledSkillFromSource = vi.fn(async () => null);
    useSkillStore.setState({ updateInstalledSkillFromSource });

    await useSkillStore
      .getState()
      .batchUpdateSelectedSkills(["s1", "s2"], { overwriteLocalChanges: true });

    const firstOptions = updateInstalledSkillFromSource.mock.calls[0]?.[1] as
      | { overwriteLocalChanges?: boolean; requestId?: string }
      | undefined;
    const secondOptions = updateInstalledSkillFromSource.mock.calls[1]?.[1] as
      | { overwriteLocalChanges?: boolean; requestId?: string }
      | undefined;
    expect(firstOptions?.overwriteLocalChanges).toBe(true);
    expect(secondOptions?.overwriteLocalChanges).toBe(true);
    expect(firstOptions?.requestId).toBeTruthy();
    expect(secondOptions?.requestId).toBeTruthy();
    expect(firstOptions?.requestId).not.toBe(secondOptions?.requestId);
  });

  it("reports progress before each item with index, total, and skill name", async () => {
    resetStore([
      makeSkill({ id: "s1", name: "alpha" }),
      makeSkill({ id: "s2", name: "beta" }),
    ]);
    const updateInstalledSkillFromSource = vi.fn(async () => null);
    useSkillStore.setState({ updateInstalledSkillFromSource });
    const onProgress = vi.fn();

    await useSkillStore
      .getState()
      .batchUpdateSelectedSkills(["s1", "s2"], { onProgress });

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenNthCalledWith(1, {
      index: 0,
      total: 2,
      skillId: "s1",
      skillName: "alpha",
      requestId: expect.any(String),
    });
    expect(onProgress).toHaveBeenNthCalledWith(2, {
      index: 1,
      total: 2,
      skillId: "s2",
      skillName: "beta",
      requestId: expect.any(String),
    });
    const [firstProgress, secondProgress] = onProgress.mock.calls.map(
      (call) => call[0] as { requestId: string },
    );
    expect(firstProgress.requestId).not.toBe(secondProgress.requestId);
  });

  it("keeps the legacy two-argument call working with no options", async () => {
    resetStore([makeSkill({ id: "s1", name: "alpha" })]);
    const updateInstalledSkillFromSource = vi.fn(async () => ({
      status: "updated",
      skill: makeSkill({ id: "s1" }),
      check: makeCheck("update-available"),
    }));
    useSkillStore.setState({ updateInstalledSkillFromSource });

    const summary = await useSkillStore
      .getState()
      .batchUpdateSelectedSkills(["s1"]);

    expect(summary.succeeded).toEqual(["s1"]);
    expect(summary.failed).toEqual([]);
    expect(summary.itemResults).toHaveLength(1);
    expect(updateInstalledSkillFromSource).toHaveBeenCalledWith("s1", {
      requestId: expect.any(String),
    });
  });
});

describe("skill store checkAllSkillUpdates progress", () => {
  beforeEach(() => {
    installWindowMocks();
    localStorage.clear();
  });

  it("invokes onProgress after each per-skill check", async () => {
    const skills = [
      makeSkill({ id: "s1", name: "a", source_url: "https://github.com/o/a" }),
      makeSkill({ id: "s2", name: "b", source_url: "https://github.com/o/b" }),
    ];
    resetStore(skills);
    const getInstalledSkillSourceUpdateStatus = vi.fn(async (skillId: string) => ({
      status: "up-to-date",
      skillId,
      registrySkill: { slug: skillId } as never,
      remoteHash: "h",
      remoteContent: "",
      localModified: false,
      remoteChanged: false,
      shouldInitializeBaseline: false,
      hasStaleTargets: false,
    }));
    useSkillStore.setState({ getInstalledSkillSourceUpdateStatus });
    const onProgress = vi.fn();

    await useSkillStore.getState().checkAllSkillUpdates(onProgress);

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenNthCalledWith(1, 1, 2);
    expect(onProgress).toHaveBeenNthCalledWith(2, 2, 2);
  });
});
