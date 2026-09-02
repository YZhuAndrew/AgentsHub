import type {
  Dispatch,
  DragEvent as ReactDragEvent,
  MouseEvent,
  SetStateAction,
} from "react";
import type { PromptSummary } from "@agentshub/shared/types";
import type { PromptDropPosition } from "../prompt/prompt-drag-utils";

export interface PromptCardProps {
  prompt: PromptSummary;
  depth: number;
  childCount: number;
  parentTitle?: string;
  isCollapsed: boolean;
  isSelected: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  dropPosition: PromptDropPosition | null;
  /**
   * Handlers take the bound prompt/promptId so parents can pass stable
   * references and the memoized card bails out on unrelated parent renders;
   * the card performs the per-row binding internally.
   */
  onSelect: (prompt: PromptSummary, event: MouseEvent) => void;
  onDoubleClick?: (prompt: PromptSummary, event: MouseEvent) => void;
  onContextMenu: (event: MouseEvent, prompt: PromptSummary) => void;
  onDragStart: (
    event: ReactDragEvent<HTMLDivElement>,
    promptId: string,
  ) => void;
  onDragEnd: (event: ReactDragEvent<HTMLDivElement>) => void;
  onDragOver: (event: ReactDragEvent<HTMLDivElement>, promptId: string) => void;
  onDragEnter: (
    event: ReactDragEvent<HTMLDivElement>,
    promptId: string,
  ) => void;
  onDragLeave: (event: ReactDragEvent<HTMLDivElement>) => void;
  onDrop: (
    event: ReactDragEvent<HTMLDivElement>,
    promptId: string,
  ) => void | Promise<void>;
  onToggleCollapse: (promptId: string) => void;
  highlightTerms: string[];
}

export interface VirtualizedPromptListProps {
  prompts: PromptSummary[];
  selectedPromptIdSet: Set<string>;
  highlightTerms: string[];
  collapsedPromptIds: Set<string>;
  onCollapsedPromptIdsChange: Dispatch<SetStateAction<Set<string>>>;
  onSelect: (prompt: PromptSummary, event: MouseEvent) => void;
  onDoubleClick: (prompt: PromptSummary, event: MouseEvent) => void;
  onContextMenu: (event: MouseEvent, prompt: PromptSummary) => void;
  onMovePrompt: (
    promptId: string,
    newParentId: string | null,
    newOrder: number,
  ) => Promise<void> | void;
}
