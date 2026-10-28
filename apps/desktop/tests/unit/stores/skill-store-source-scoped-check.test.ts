import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));
vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import type {
  Skill,
  SkillStoreSource,
} from "@agentshub/shared/types";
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

function makeSource(
  overrides: Partial<SkillStoreSource> & Pick<SkillStoreSource, "id" | "url">,
): SkillStoreSource {
  return {
    name: overrides.id,
    type: "git-repo",
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

function resetStore(skills: Skill[] = [], customStoreSources: SkillStoreSource[] = []) {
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
    customStoreSources,
    selectedStoreSourceId: "official",
    remoteStoreEntries: {},
    pendingPluginChildDeploySkillIds: [],
    translationCache: {},
  });
}

function stubStatus(
  status: "update-available" | "up-to-date",
  skillId: string,
) {
  return {
    status,
    skillId,
    registrySkill: { slug: skillId, name: skillId } as never,
    remoteHash: "h",
    remoteContent: "",
    localModified: false,
    remoteChanged: status === "update-available",
    shouldInitializeBaseline: false,
    hasStaleTargets: false,
  };
}

describe("checkSourceSkillUpdates", () => {
  beforeEach(() => {
    installWindowMocks();
    localStorage.clear();
    resetStore();
  });

  it("checks only skills bound to the source and merges statuses", async () => {
    const source = makeSource({ id: "repo", url: "https://github.com/o/r" });
    resetStore(
      [
        makeSkill({
          id: "bound-1",
          source_url: "https://github.com/o/r/tree/main/skills/a",
        }),
        makeSkill({
          id: "bound-2",
          source_url: "https://github.com/o/r/tree/main/skills/b",
        }),
        makeSkill({ id: "other", source_url: "https://github.com/o/other" }),
        makeSkill({ id: "local", name: "no source" }),
      ],
      [source],
    );

    const getInstalledSkillSourceUpdateStatus = vi.fn(async (skillId: string) =>
      stubStatus(skillId === "bound-1" ? "update-available" : "up-to-date", skillId),
    );
    useSkillStore.setState({ skillUpdateStatuses: { other: stubStatus("up-to-date", "other") }, getInstalledSkillSourceUpdateStatus });

    const summary = await useSkillStore.getState().checkSourceSkillUpdates("repo");

    expect(summary).toEqual({ checked: 2, updated: 1, upToDate: 1, failed: 0 });
    const checkedIds = getInstalledSkillSourceUpdateStatus.mock.calls.map(
      (call) => call[0],
    );
    expect(checkedIds.sort()).toEqual(["bound-1", "bound-2"]);
    const statuses = useSkillStore.getState().skillUpdateStatuses;
    expect(statuses["bound-1"].status).toBe("update-available");
    expect(statuses["bound-2"].status).toBe("up-to-date");
    // Skills outside the source keep their previous status untouched.
    expect(statuses.other.status).toBe("up-to-date");
    expect(useSkillStore.getState().isCheckingAllUpdates).toBe(false);
    expect(useSkillStore.getState().lastBulkCheckAt).toBeGreaterThan(0);
  });

  it("returns zeros without checking when the source is unknown or unbound", async () => {
    const getInstalledSkillSourceUpdateStatus = vi.fn();
    useSkillStore.setState({ getInstalledSkillSourceUpdateStatus });

    const missing = await useSkillStore
      .getState()
      .checkSourceSkillUpdates("does-not-exist");
    expect(missing).toEqual({ checked: 0, updated: 0, upToDate: 0, failed: 0 });

    const source = makeSource({ id: "repo", url: "https://github.com/o/r" });
    resetStore(
      [makeSkill({ id: "other", source_url: "https://github.com/o/other" })],
      [source],
    );
    const empty = await useSkillStore.getState().checkSourceSkillUpdates("repo");
    expect(empty).toEqual({ checked: 0, updated: 0, upToDate: 0, failed: 0 });
    expect(getInstalledSkillSourceUpdateStatus).not.toHaveBeenCalled();
  });

  it("records failures without aborting and keeps prior statuses on null checks", async () => {
    const source = makeSource({ id: "repo", url: "https://github.com/o/r" });
    resetStore(
      [
        makeSkill({ id: "s1", source_url: "https://github.com/o/r/tree/main/a" }),
        makeSkill({ id: "s2", source_url: "https://github.com/o/r/tree/main/b" }),
      ],
      [source],
    );

    const getInstalledSkillSourceUpdateStatus = vi.fn(async (skillId: string) => {
      if (skillId === "s1") throw new Error("network down");
      if (skillId === "s2") return null;
      return stubStatus("up-to-date", skillId);
    });
    useSkillStore.setState({
      skillUpdateStatuses: { s2: stubStatus("update-available", "s2") },
      getInstalledSkillSourceUpdateStatus,
    });

    const summary = await useSkillStore.getState().checkSourceSkillUpdates("repo");

    expect(summary).toEqual({ checked: 2, updated: 0, upToDate: 0, failed: 2 });
    // s2's previous status stays as the last known state.
    expect(useSkillStore.getState().skillUpdateStatuses.s2?.status).toBe(
      "update-available",
    );
  });

  it("does not start while another bulk check is in progress", async () => {
    const source = makeSource({ id: "repo", url: "https://github.com/o/r" });
    resetStore(
      [makeSkill({ id: "s1", source_url: "https://github.com/o/r/tree/main/a" })],
      [source],
    );
    const getInstalledSkillSourceUpdateStatus = vi.fn();
    useSkillStore.setState({ getInstalledSkillSourceUpdateStatus, isCheckingAllUpdates: true });

    const summary = await useSkillStore.getState().checkSourceSkillUpdates("repo");

    expect(summary).toEqual({ checked: 0, updated: 0, upToDate: 0, failed: 0 });
    expect(getInstalledSkillSourceUpdateStatus).not.toHaveBeenCalled();
  });
});
