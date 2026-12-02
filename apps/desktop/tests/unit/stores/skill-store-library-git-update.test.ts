import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/renderer/services/ai", () => ({
  chatCompletion: vi.fn(),
}));

vi.mock("../../../src/renderer/services/webdav-save-sync", () => ({
  scheduleAllSaveSync: vi.fn(),
}));

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { createSkillFixture } from "../../fixtures/skills";
import { installWindowMocks } from "../../helpers/window";
import { resetSkillStore } from "./skill-store-source-helpers";

function makeLibraryGitSkill(overrides = {}) {
  return createSkillFixture({
    id: "lib-git-1",
    name: "git-skill",
    library_root_id: "root-1",
    library_path: "git-skill",
    repo_kind: "git",
    local_repo_path: "/tmp/library/git-skill",
    source_url: "https://github.com/YZhu/git-skill",
    source_branch: "main",
    ...overrides,
  });
}

function mockLibraryGit(payload: unknown, outcome?: unknown) {
  const gitFetch = vi.fn().mockResolvedValue(payload);
  const gitFastForward = vi.fn().mockResolvedValue(outcome ?? null);
  (window as unknown as { api: { skill: Record<string, unknown> } }).api.skill.library =
    {
      gitFetch,
      gitFastForward,
      gitState: vi.fn().mockResolvedValue(payload),
    };
  return { gitFetch, gitFastForward };
}

describe("library git update routing", () => {
  beforeEach(() => {
    resetSkillStore();
    installWindowMocks({
      api: {
        skill: {
          getAll: vi.fn(),
          update: vi.fn(),
          syncFromRepo: vi.fn(),
          writeLocalFile: vi.fn(),
        },
      },
    });
  });

  it("checks updates through the library fetch channel without registry clones", async () => {
    const skill = makeLibraryGitSkill();
    useSkillStore.setState({ skills: [skill] });
    const { gitFetch } = mockLibraryGit({
      skillId: skill.id,
      state: { branch: "main", ahead: 0, behind: 2, dirtyCount: 0 },
      gitStatus: "{}",
      gitStatusCheckedAt: 1,
      remoteHeadCommit: null,
      fetch: { status: "update-available", behind: 2 },
    });
    const fetchRemoteContent = vi.fn();
    (window as unknown as { api: { skill: Record<string, unknown> } }).api.skill.fetchRemoteContent =
      fetchRemoteContent;

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(skill.id);

    expect(gitFetch).toHaveBeenCalledWith(skill.id);
    expect(check?.status).toBe("update-available");
    // The clone-based registry comparison must not run for library skills.
    // 库技能不得再走克隆比对的注册表检查。
    expect(fetchRemoteContent).not.toHaveBeenCalled();
  });

  it("maps a dirty working tree to local-modified and divergence to conflict", async () => {
    const skill = makeLibraryGitSkill({ id: "lib-git-dirty" });
    useSkillStore.setState({ skills: [skill] });
    mockLibraryGit({
      skillId: skill.id,
      state: { branch: "main", ahead: 0, behind: 0, dirtyCount: 3 },
      gitStatus: "{}",
      gitStatusCheckedAt: 1,
      remoteHeadCommit: null,
      fetch: { status: "up-to-date", behind: 0 },
    });
    const dirty = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(skill.id);
    expect(dirty?.status).toBe("local-modified");

    const diverged = makeLibraryGitSkill({ id: "lib-git-diverged" });
    useSkillStore.setState({ skills: [diverged, skill] });
    mockLibraryGit(
      {
        skillId: diverged.id,
        state: { branch: "main", ahead: 1, behind: 2, dirtyCount: 0 },
        gitStatus: "{}",
        gitStatusCheckedAt: 1,
        remoteHeadCommit: null,
        fetch: { status: "update-available", behind: 2 },
      },
      null,
    );
    const conflict = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(diverged.id);
    expect(conflict?.status).toBe("conflict");
  });

  it("applies an update through the ff channel and refreshes the projection", async () => {
    const skill = makeLibraryGitSkill();
    const refreshed = { ...skill, version: "2.0.0", updated_at: 999 };
    useSkillStore.setState({ skills: [skill], skillUpdateStatuses: {} });
    const { gitFastForward } = mockLibraryGit(null, {
      status: "updated",
      commit: "abc",
    });
    const syncFromRepo = vi.fn().mockResolvedValue(refreshed);
    (window as unknown as { api: { skill: Record<string, unknown> } }).api.skill.syncFromRepo =
      syncFromRepo;

    const result = await useSkillStore
      .getState()
      .updateInstalledSkillFromSource(skill.id);

    expect(gitFastForward).toHaveBeenCalledWith(skill.id);
    expect(result?.status).toBe("updated");
    expect(syncFromRepo).toHaveBeenCalledWith(skill.id);
  });

  it("surfaces ff refusals as local-modified or conflict results", async () => {
    const dirty = makeLibraryGitSkill({ id: "lib-git-ff-dirty" });
    const diverged = makeLibraryGitSkill({ id: "lib-git-ff-diverged" });
    useSkillStore.setState({ skills: [dirty, diverged] });
    const { gitFastForward } = mockLibraryGit(null, {
      status: "local-changes-conflict",
      detail: "SKILL.md",
    });
    let result = await useSkillStore
      .getState()
      .updateInstalledSkillFromSource(dirty.id);
    expect(result?.status).toBe("local-modified");

    const secondMock = mockLibraryGit(null, { status: "diverged", detail: "ahead" });
    result = await useSkillStore
      .getState()
      .updateInstalledSkillFromSource(diverged.id);
    expect(result?.status).toBe("conflict");
    expect(secondMock.gitFastForward).toHaveBeenLastCalledWith(diverged.id);
  });

  it("reports source-unavailable when the fetch channel fails", async () => {
    const skill = makeLibraryGitSkill({ id: "lib-git-offline" });
    useSkillStore.setState({ skills: [skill] });
    mockLibraryGit({
      skillId: skill.id,
      state: null,
      gitStatus: "",
      gitStatusCheckedAt: 1,
      remoteHeadCommit: null,
    });
    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(skill.id);
    expect(check?.status).toBe("source-unavailable");
  });

  it("keeps the registry path for non-library skills", async () => {
    const legacy = createSkillFixture({
      id: "legacy-registry-1",
      content_url: "https://example.com/SKILL.md",
    });
    useSkillStore.setState({ skills: [legacy] });
    const gitFetch = vi.fn();
    (window as unknown as { api: { skill: Record<string, unknown> } }).api.skill.library =
      { gitFetch, gitFastForward: vi.fn() };
    const fetchRemoteContent = vi
      .fn()
      .mockRejectedValue(new Error("network down"));
    (window as unknown as { api: { skill: Record<string, unknown> } }).api.skill.fetchRemoteContent =
      fetchRemoteContent;

    const check = await useSkillStore
      .getState()
      .getInstalledSkillSourceUpdateStatus(legacy.id);
    expect(gitFetch).not.toHaveBeenCalled();
    expect(check?.status).toBe("source-unavailable");
  });
});
