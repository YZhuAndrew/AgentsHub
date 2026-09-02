import { fireEvent, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Prompt } from "@agentshub/shared/types";

import { PromptCard } from "../../../src/renderer/components/layout/PromptListCard";
import { renderWithI18n } from "../../helpers/i18n";

const prompt: Prompt = {
  id: "prompt-bind-1",
  title: "Binding prompt",
  description: "Binding description",
  promptType: "text",
  systemPrompt: "",
  userPrompt: "Write something.",
  variables: [],
  tags: [],
  folderId: null,
  parentId: null,
  order: 0,
  isFavorite: false,
  isPinned: false,
  version: 1,
  currentVersion: 1,
  usageCount: 0,
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
};

function Harness({
  onSelect,
  onDoubleClick,
  onContextMenu,
  onToggleCollapse,
}: {
  onSelect: (prompt: Prompt, event: MouseEvent) => void;
  onDoubleClick: (prompt: Prompt, event: MouseEvent) => void;
  onContextMenu: (event: MouseEvent, prompt: Prompt) => void;
  onToggleCollapse: (promptId: string) => void;
}) {
  // Simulate a parent whose handlers are stable across re-renders.
  const handlersRef = useRef({
    onSelect,
    onDoubleClick,
    onContextMenu,
    onToggleCollapse,
  });
  handlersRef.current = {
    onSelect,
    onDoubleClick,
    onContextMenu,
    onToggleCollapse,
  };
  return (
    <PromptCard
      prompt={prompt}
      depth={0}
      childCount={1}
      isCollapsed={false}
      isSelected={false}
      isDragging={false}
      isDropTarget={false}
      dropPosition={null}
      onSelect={(selected, event) =>
        handlersRef.current.onSelect(selected, event)
      }
      onDoubleClick={(selected, event) =>
        handlersRef.current.onDoubleClick(selected, event)
      }
      onContextMenu={(event, selected) =>
        handlersRef.current.onContextMenu(event, selected)
      }
      onDragStart={vi.fn()}
      onDragEnd={vi.fn()}
      onDragOver={vi.fn()}
      onDragEnter={vi.fn()}
      onDragLeave={vi.fn()}
      onDrop={vi.fn()}
      onToggleCollapse={(promptId) =>
        handlersRef.current.onToggleCollapse(promptId)
      }
      highlightTerms={[]}
    />
  );
}

describe("PromptCard callback binding", () => {
  it("passes the prompt and event to selection, double-click, and context handlers", async () => {
    const onSelect = vi.fn();
    const onDoubleClick = vi.fn();
    const onContextMenu = vi.fn();
    const onToggleCollapse = vi.fn();

    await renderWithI18n(
      <Harness
        onSelect={onSelect}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onToggleCollapse={onToggleCollapse}
      />,
      { language: "en" },
    );

    const card = screen
      .getByText("Binding prompt")
      .closest('[role="button"]') as HTMLElement;
    fireEvent.click(card);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: prompt.id });
    expect(onSelect.mock.calls[0]?.[1]).toBeInstanceOf(Object);

    fireEvent.contextMenu(card);
    expect(onContextMenu).toHaveBeenCalledTimes(1);
    expect(onContextMenu.mock.calls[0]?.[1]).toMatchObject({ id: prompt.id });

    fireEvent.doubleClick(card);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    expect(onDoubleClick.mock.calls[0]?.[0]).toMatchObject({ id: prompt.id });

    fireEvent.click(screen.getByTestId("prompt-card-collapse-toggle"));
    expect(onToggleCollapse).toHaveBeenCalledWith(prompt.id);
  });

  it("selects via keyboard activation with the prompt bound", async () => {
    const onSelect = vi.fn();
    await renderWithI18n(
      <Harness
        onSelect={onSelect}
        onDoubleClick={vi.fn()}
        onContextMenu={vi.fn()}
        onToggleCollapse={vi.fn()}
      />,
      { language: "en" },
    );
    fireEvent.keyDown(
      screen.getByText("Binding prompt").closest('[role="button"]'),
      { key: "Enter" },
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: prompt.id });
  });
});
