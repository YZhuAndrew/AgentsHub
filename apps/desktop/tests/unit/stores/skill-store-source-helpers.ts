import { vi } from "vitest";

import { useSkillStore } from "../../../src/renderer/stores/skill.store";
// Module-level check cache in skill-registry-actions.ts outlives individual
// tests (120s TTL keyed by skill id), so every store reset must drop it to
// keep tests isolated from each other.
import { resetInstalledSourceCheckCacheForTests } from "../../../src/renderer/stores/skill/skill-registry-actions";
import { createSkillFixture } from "../../fixtures/skills";

const resetSkillStore = () => {
  resetInstalledSourceCheckCacheForTests();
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
