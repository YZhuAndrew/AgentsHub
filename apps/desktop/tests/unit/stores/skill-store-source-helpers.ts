import { vi } from "vitest";

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
import { createSkillFixture } from "../../fixtures/skills";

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
  operation: "install" | "update" = "update",
) {
  const runPackageOperation = vi.fn().mockResolvedValue({
    status: "completed",
    operation,
    skill,
  });
  (window as any).api.skill.runPackageOperation = runPackageOperation;
  return runPackageOperation;
}

function mockRemoteGitSnapshot(
  content: string,
  directoryFingerprint = "remote-package-fingerprint",
) {
  const getRemoteGitPackageSnapshot = vi.fn().mockResolvedValue({
    content,
    directoryFingerprint,
  });
  (window as any).api.skill.getRemoteGitPackageSnapshot =
    getRemoteGitPackageSnapshot;
  return getRemoteGitPackageSnapshot;
}

export { mockCompletedPackageOperation, mockRemoteGitSnapshot, resetSkillStore };
