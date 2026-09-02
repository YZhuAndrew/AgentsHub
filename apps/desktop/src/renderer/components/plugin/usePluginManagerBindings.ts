import { useShallow } from "zustand/react/shallow";
import { useMcpStore } from "../../stores/mcp.store";
import { usePluginStore } from "../../stores/plugin.store";
import {
  DEFAULT_SKILL_LIST_PAGE_SIZE,
  SKILL_LIST_PAGE_SIZE_OPTIONS,
  useSettingsStore,
} from "../../stores/settings.store";
import { useSkillStore } from "../../stores/skill.store";
import { useUIStore } from "../../stores/ui.store";

function usePluginManagerSkillBindings() {
  const skills = useSkillStore((state) => state.skills);
  const loadSkills = useSkillStore((state) => state.loadSkills);
  const scanLocalPreview = useSkillStore((state) => state.scanLocalPreview);
  const importScannedSkills = useSkillStore(
    (state) => state.importScannedSkills,
  );
  const selectSkill = useSkillStore((state) => state.selectSkill);
  const setSkillStoreView = useSkillStore((state) => state.setStoreView);
  const requestPluginChildSkillDeploy = useSkillStore(
    (state) => state.requestPluginChildSkillDeploy,
  );
  return {
    skills,
    loadSkills,
    scanLocalPreview,
    importScannedSkills,
    selectSkill,
    setSkillStoreView,
    requestPluginChildSkillDeploy,
  };
}

function usePluginManagerMcpBindings() {
  const loadMcp = useMcpStore((state) => state.load);
  const selectMcpServer = useMcpStore((state) => state.selectServer);
  const setMcpSelectedTab = useMcpStore((state) => state.setSelectedTab);
  const requestPluginChildMcpDeploy = useMcpStore(
    (state) => state.requestPluginChildMcpDeploy,
  );
  return {
    loadMcp,
    selectMcpServer,
    setMcpSelectedTab,
    requestPluginChildMcpDeploy,
  };
}

function usePluginManagerSettingsBindings() {
  const storedPluginPageSize = useSettingsStore(
    (state) => state.skillListPageSize,
  );
  const setPluginPageSize = useSettingsStore(
    (state) => state.setSkillListPageSize,
  );
  const pageSize = SKILL_LIST_PAGE_SIZE_OPTIONS.includes(
    storedPluginPageSize as (typeof SKILL_LIST_PAGE_SIZE_OPTIONS)[number],
  )
    ? storedPluginPageSize
    : DEFAULT_SKILL_LIST_PAGE_SIZE;
  return { pageSize, setPluginPageSize };
}

export function usePluginManagerBindings() {
  // Narrow the subscription to the fields the plugin page consumes: a
  // whole-store subscribe re-rendered the entire manager on every unrelated
  // store write (market previews, background loads).
  const pluginStore = usePluginStore(
    useShallow((state) => ({
      addCustomStoreSource: state.addCustomStoreSource,
      customStoreSources: state.customStoreSources,
      deletePlugin: state.deletePlugin,
      distributePlugin: state.distributePlugin,
      error: state.error,
      filterTags: state.filterTags,
      importChildMcpServers: state.importChildMcpServers,
      importLocalPluginPackage: state.importLocalPluginPackage,
      importSourcePlugin: state.importSourcePlugin,
      installMarketPlugin: state.installMarketPlugin,
      isLoading: state.isLoading,
      library: state.library,
      libraryGalleryColumns: state.libraryGalleryColumns,
      libraryViewMode: state.libraryViewMode,
      load: state.load,
      marketEntries: state.marketEntries,
      marketPreviews: state.marketPreviews,
      marketSources: state.marketSources,
      previewMarketPlugin: state.previewMarketPlugin,
      previewSourcePlugin: state.previewSourcePlugin,
      removeCustomStoreSource: state.removeCustomStoreSource,
      removePluginDistribution: state.removePluginDistribution,
      searchQuery: state.searchQuery,
      selectedMarketSourceId: state.selectedMarketSourceId,
      selectedTab: state.selectedTab,
      setLibraryGalleryColumns: state.setLibraryGalleryColumns,
      setLibraryViewMode: state.setLibraryViewMode,
      setSelectedMarketSourceId: state.setSelectedMarketSourceId,
      setSelectedTab: state.setSelectedTab,
      sourceUpdateChecks: state.sourceUpdateChecks,
      targetMatrix: state.targetMatrix,
      toggleCustomStoreSource: state.toggleCustomStoreSource,
      updateCustomStoreSource: state.updateCustomStoreSource,
      updatePluginFromSource: state.updatePluginFromSource,
      updatePluginMetadata: state.updatePluginMetadata,
    })),
  );
  const skillBindings = usePluginManagerSkillBindings();
  const mcpBindings = usePluginManagerMcpBindings();
  const settingsBindings = usePluginManagerSettingsBindings();
  const setAppModule = useUIStore((state) => state.setAppModule);
  return {
    pluginStore,
    setAppModule,
    ...skillBindings,
    ...mcpBindings,
    ...settingsBindings,
  };
}

export type PluginManagerBindings = ReturnType<typeof usePluginManagerBindings>;
