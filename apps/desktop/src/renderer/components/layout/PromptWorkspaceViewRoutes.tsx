import { useCallback } from "react";
import { PromptViewContainers } from "../prompt/PromptViewContainers";
import { usePromptWorkspaceContext } from "./PromptWorkspaceContext";

export function PromptWorkspaceViewRoutes() {
  const { actions, derived, state, stores } = usePromptWorkspaceContext();
  return (
    <PromptViewContainers
      viewMode={stores.promptData.viewMode}
      prompts={stores.promptData.prompts}
      selectedId={stores.promptData.selectedId}
      sortedPrompts={derived.sortedPrompts}
      visiblePrompts={derived.visiblePrompts}
      highlightTerms={derived.highlightTerms}
      cardActions={getPromptCardActions(actions, stores, state)}
      tableActions={getPromptTableActions(actions, state)}
    />
  );
}

function getPromptCardActions(
  actions: ReturnType<typeof usePromptWorkspaceContext>["actions"],
  stores: ReturnType<typeof usePromptWorkspaceContext>["stores"],
  state: ReturnType<typeof usePromptWorkspaceContext>["state"],
) {
  return {
    onSelect: stores.promptActions.selectPrompt,
    onToggleFavorite: stores.promptActions.toggleFavorite,
    onCopy: actions.handleCopyPrompt,
    onEdit: state.dialogs.setEditingPrompt,
    onDelete: actions.handleDeletePrompt,
    onAiTest: actions.handleAiTestFromTable,
    onVersionHistory: actions.handleVersionHistory,
    onViewDetail: actions.handleViewDetail,
    onContextMenu: actions.handleContextMenu,
  };
}

function getPromptTableActions(
  actions: ReturnType<typeof usePromptWorkspaceContext>["actions"],
  state: ReturnType<typeof usePromptWorkspaceContext>["state"],
) {
  return {
    aiResults: state.ai.aiResponseCache,
    collapsedPromptIds: state.detail.collapsedPromptIds,
    onCollapsedPromptIdsChange: state.detail.setCollapsedPromptIds,
    onBatchFavorite: actions.handleBatchFavorite,
    onBatchMove: actions.handleBatchMove,
    onBatchDelete: actions.handleBatchDelete,
    onMovePrompt: actions.handleMovePromptInTree,
  };
}
