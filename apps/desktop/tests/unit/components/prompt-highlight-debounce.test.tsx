import { act } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PROMPT_HIGHLIGHT_DEBOUNCE_MS,
  useDebouncedHighlightQuery,
} from "../../../src/renderer/components/layout/usePromptWorkspaceDerived";
import { renderWithI18n } from "../../helpers/i18n";

function Probe({
  searchQuery,
  onChange,
}: {
  searchQuery: string;
  onChange: (value: string) => void;
}) {
  const [query, setQuery] = useState(searchQuery);
  const debounced = useDebouncedHighlightQuery(query);
  onChange((next: string) => setQuery(next));
  return (
    <div>
      <span data-testid="live">{query}</span>
      <span data-testid="debounced">{debounced}</span>
    </div>
  );
}

describe("useDebouncedHighlightQuery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("trails rapid query changes and settles on the final value", async () => {
    let update: (value: string) => void = () => undefined;

    const view = await renderWithI18n(
      <Probe searchQuery="" onChange={(fn) => (update = fn)} />,
      { language: "en" },
    );
    expect(view.getByTestId("debounced").textContent).toBe("");

    await act(async () => {
      update("git");
    });
    await act(async () => {
      vi.advanceTimersByTime(PROMPT_HIGHLIGHT_DEBOUNCE_MS);
    });
    expect(view.getByTestId("debounced").textContent).toBe("git");

    // Two more keystrokes inside one debounce window: the intermediate
    // value must never render, only the settled one. The update act is
    // kept separate from the timer act so the effect re-schedule flushes
    // before the clock advances.
    await act(async () => {
      update("gith");
    });
    await act(async () => {
      update("github");
    });
    await act(async () => {
      vi.advanceTimersByTime(PROMPT_HIGHLIGHT_DEBOUNCE_MS - 20);
    });
    expect(view.getByTestId("debounced").textContent).toBe("git");
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    expect(view.getByTestId("debounced").textContent).toBe("github");
  });

  it("clears immediately when the query is emptied", async () => {
    let update: (value: string) => void = () => undefined;

    const view = await renderWithI18n(
      <Probe searchQuery="rules" onChange={(fn) => (update = fn)} />,
      { language: "en" },
    );
    await act(async () => {
      vi.advanceTimersByTime(PROMPT_HIGHLIGHT_DEBOUNCE_MS);
    });
    expect(view.getByTestId("debounced").textContent).toBe("rules");

    await act(async () => {
      update("");
    });
    expect(view.getByTestId("debounced").textContent).toBe("");
  });
});
