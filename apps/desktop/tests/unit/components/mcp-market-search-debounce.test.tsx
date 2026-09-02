import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MCP_MARKET_SEARCH_DEBOUNCE_MS,
  useMcpMarketSourceLoading,
} from "../../../src/renderer/components/mcp/useMcpManagerLifecycle";
import { renderWithI18n } from "../../helpers/i18n";

function Harness({
  loadMarketSource,
  searchQuery,
  selectedTab = "market",
}: {
  loadMarketSource: ReturnType<typeof vi.fn>;
  searchQuery: string;
  selectedTab?: "market" | "library";
}) {
  useMcpMarketSourceLoading({
    loadMarketSource,
    marketSources: [{ id: "remote-source" }],
    searchQuery,
    selectedMarketSourceId: "remote-source",
    selectedTab,
  });
  return null;
}

describe("MCP market source loading debounce", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads the market source once per idle search window, not per keystroke", async () => {
    const loadMarketSource = vi.fn().mockResolvedValue(undefined);

    const view = await renderWithI18n(
      <Harness loadMarketSource={loadMarketSource} searchQuery="" />,
      { language: "en" },
    );

    // Typing "git", "gith", "github" in quick succession: each keystroke
    // must reset the timer instead of firing its own remote fetch.
    for (const query of ["git", "gith", "github"]) {
      await act(async () => {
        view.rerender(
          <Harness loadMarketSource={loadMarketSource} searchQuery={query} />,
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(MCP_MARKET_SEARCH_DEBOUNCE_MS - 50);
      });
      expect(loadMarketSource).not.toHaveBeenCalled();
    }

    await act(async () => {
      vi.advanceTimersByTime(50);
    });
    expect(loadMarketSource).toHaveBeenCalledTimes(1);
    expect(loadMarketSource).toHaveBeenCalledWith("remote-source");
  });

  it("cancels a pending load when the tab switches away from the market", async () => {
    const loadMarketSource = vi.fn().mockResolvedValue(undefined);

    const view = await renderWithI18n(
      <Harness loadMarketSource={loadMarketSource} searchQuery="" />,
      { language: "en" },
    );

    await act(async () => {
      view.rerender(
        <Harness
          loadMarketSource={loadMarketSource}
          searchQuery=""
          selectedTab="library"
        />,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(MCP_MARKET_SEARCH_DEBOUNCE_MS * 2);
    });
    expect(loadMarketSource).not.toHaveBeenCalled();
  });
});
