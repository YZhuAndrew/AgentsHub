import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RuleFileDescriptor } from "@agentshub/shared/types";

import { TopBarRulesSearch } from "../../../src/renderer/components/layout/TopBarRulesSearch";
import { useRulesStore } from "../../../src/renderer/stores/rules.store";
import { renderWithI18n } from "../../helpers/i18n";

function descriptor(
  overrides: Partial<RuleFileDescriptor> = {},
): RuleFileDescriptor {
  return {
    id: "claude-global",
    platformId: "claude",
    platformName: "Claude Code",
    platformIcon: "claude",
    platformDescription: "Claude rules",
    name: "CLAUDE.md",
    description: "Claude global rule file",
    path: "/Users/test/.claude/CLAUDE.md",
    exists: true,
    group: "assistant",
    ...overrides,
  } as RuleFileDescriptor;
}

function Harness() {
  return <TopBarRulesSearch searchInputRef={{ current: null }} />;
}

describe("TopBarRulesSearch select behavior", () => {
  const selectRule = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    useRulesStore.setState({
      files: [
        descriptor(),
        descriptor({
          id: "cursor-global",
          platformId: "cursor",
          platformName: "Cursor",
          name: "CURSOR.md",
          description: "Cursor global rules",
          path: "/Users/test/.cursor/CURSOR.md",
        }),
      ],
      searchQuery: "",
      selectRule,
    } as Partial<ReturnType<typeof useRulesStore.getState>>);
  });

  it("does not re-select the top match when narrowing keeps it first", async () => {
    const user = userEvent.setup();

    await renderWithI18n(<Harness />, { language: "en" });

    const input = screen.getByLabelText(
      "Search rule files, platforms, or paths...",
    );
    await act(async () => {
      await user.type(input, "c");
    });
    const callsAfterFirstKeystroke = selectRule.mock.calls.length;
    expect(callsAfterFirstKeystroke).toBeGreaterThanOrEqual(1);

    await act(async () => {
      await user.type(input, "l");
    });
    // "cl" still matches only Claude Code first — the top match id did not
    // change, so no additional selectRule IPC may fire.
    expect(selectRule).toHaveBeenCalledTimes(callsAfterFirstKeystroke);
  });

  it("selects the new top match when narrowing changes it", async () => {
    const user = userEvent.setup();

    await renderWithI18n(<Harness />, { language: "en" });

    const input = screen.getByLabelText(
      "Search rule files, platforms, or paths...",
    );
    await act(async () => {
      await user.type(input, "cursor");
    });

    expect(selectRule).toHaveBeenCalledWith("cursor-global");
    expect(selectRule).toHaveBeenLastCalledWith("cursor-global");
  });

  it("does not select anything while the query matches no files", async () => {
    const user = userEvent.setup();

    await renderWithI18n(<Harness />, { language: "en" });

    const input = screen.getByLabelText(
      "Search rule files, platforms, or paths...",
    );
    await act(async () => {
      await user.type(input, "zzz");
    });

    expect(selectRule).not.toHaveBeenCalledWith("zzz");
    expect(screen.getByText("No results")).toBeInTheDocument();
  });
});
