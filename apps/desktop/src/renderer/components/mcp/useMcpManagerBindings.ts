import { useShallow } from "zustand/react/shallow";
import { useTranslation } from "react-i18next";
import { useSettingsStore } from "../../stores/settings.store";
import { useMcpStore } from "../../stores/mcp.store";
import { useToast } from "../ui/Toast";

/** Collects process-local state and store contracts consumed by the MCP page. */
export function useMcpManagerBindings() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const disabledPlatformIds = useSettingsStore(
    (state) => state.disabledPlatformIds,
  );
  const skillProjects = useSettingsStore((state) => state.skillProjects);
  // Narrow the subscription to the fields the MCP page consumes so
  // unrelated store writes (background loads, cache entries) do not
  // re-render the entire manager tree.
  const mcpStore = useMcpStore(
    useShallow((state) => ({
      addCustomStoreSource: state.addCustomStoreSource,
      applyMarketUpdate: state.applyMarketUpdate,
      applyTarget: state.applyTarget,
      checkMarketUpdate: state.checkMarketUpdate,
      checkServer: state.checkServer,
      checkTargetSync: state.checkTargetSync,
      consumePluginChildMcpDeployRequest:
        state.consumePluginChildMcpDeployRequest,
      createFromSource: state.createFromSource,
      createServer: state.createServer,
      customStoreSources: state.customStoreSources,
      deleteServer: state.deleteServer,
      error: state.error,
      filterTags: state.filterTags,
      healthChecks: state.healthChecks,
      importEnv: state.importEnv,
      installTemplate: state.installTemplate,
      isLoading: state.isLoading,
      library: state.library,
      load: state.load,
      loadMarketSource: state.loadMarketSource,
      loadMoreMarketSource: state.loadMoreMarketSource,
      loadingMarketSourceId: state.loadingMarketSourceId,
      loadingMoreMarketSourceId: state.loadingMoreMarketSourceId,
      marketError: state.marketError,
      marketSources: state.marketSources,
      marketTemplates: state.marketTemplates,
      pendingPluginChildDeployServerIds:
        state.pendingPluginChildDeployServerIds,
      remoteMarketEntries: state.remoteMarketEntries,
      removeCustomStoreSource: state.removeCustomStoreSource,
      removeTarget: state.removeTarget,
      removeTargetNames: state.removeTargetNames,
      searchQuery: state.searchQuery,
      selectServer: state.selectServer,
      selectedMarketSourceId: state.selectedMarketSourceId,
      selectedTab: state.selectedTab,
      setSearchQuery: state.setSearchQuery,
      setSelectedTab: state.setSelectedTab,
      syncTargets: state.syncTargets,
      targetPresets: state.targetPresets,
      targetStatus: state.targetStatus,
      targetSyncChecks: state.targetSyncChecks,
      toggleCustomStoreSource: state.toggleCustomStoreSource,
      updateCustomStoreSource: state.updateCustomStoreSource,
      updateServer: state.updateServer,
    })),
  );
  return { t, showToast, disabledPlatformIds, skillProjects, mcpStore };
}

export type McpManagerBindings = ReturnType<typeof useMcpManagerBindings>;
