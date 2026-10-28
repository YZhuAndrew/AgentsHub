import { fireEvent, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";

import type { ExternalEditorInfo } from "@agentshub/shared/types";

import {
  readLastExternalEditorId,
  SkillFileExternalEditorButton,
} from "../../../src/renderer/components/skill/SkillFileExternalEditor";
import { renderWithI18n } from "../../helpers/i18n";

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const EDITORS: ExternalEditorInfo[] = [
  { id: "vscode", name: "Visual Studio Code" },
  { id: "typora", name: "Typora" },
  { id: "zed", name: "Zed" },
];

function installSkillApi(overrides: Record<string, unknown> = {}) {
  (window as never as Record<string, unknown>).api = {
    skill: {
      listExternalEditors: vi.fn().mockResolvedValue(EDITORS),
      openWithExternalEditor: vi
        .fn()
        .mockResolvedValue({ opened: true, watchPath: "/repo/SKILL.md" }),
      selectExternalEditorApp: vi.fn().mockResolvedValue(null),
      ...overrides,
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  installSkillApi();
});

describe("SkillFileExternalEditorButton", () => {
  it("renders nothing when the runtime bridge is missing", async () => {
    delete (window as never as Record<string, unknown>).api;
    const { container } = await renderWithI18n(
      <SkillFileExternalEditorButton
        onOpened={vi.fn()}
        resolveFilePath={() => Promise.resolve("/repo/SKILL.md")}
      />,
      { language: "zh" },
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("lists detected editors and opens with the picked one", async () => {
    const onOpened = vi.fn();
    await renderWithI18n(
      <SkillFileExternalEditorButton
        onOpened={onOpened}
        resolveFilePath={() => Promise.resolve("/repo/SKILL.md")}
      />,
      { language: "zh" },
    );
    fireEvent.click(screen.getByRole("button", { name: /用外部编辑器打开/ }));
    const typora = await screen.findByRole("menuitem", { name: /Typora/ });
    expect(screen.getByRole("menuitem", { name: /Zed/ })).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: /Visual Studio Code/ }),
    ).toBeInTheDocument();
    fireEvent.click(typora);
    await waitFor(() =>
      expect(onOpened).toHaveBeenCalledWith("Typora", "/repo/SKILL.md"),
    );
    expect(window.api.skill.openWithExternalEditor).toHaveBeenCalledWith({
      editorId: "typora",
      filePath: "/repo/SKILL.md",
    });
    expect(readLastExternalEditorId()).toBe("typora");
  });

  it("orders the last used editor first with a badge", async () => {
    localStorage.setItem("prompthub.lastExternalEditorId", "zed");
    await renderWithI18n(
      <SkillFileExternalEditorButton
        onOpened={vi.fn()}
        resolveFilePath={() => Promise.resolve("/repo/SKILL.md")}
      />,
      { language: "zh" },
    );
    fireEvent.click(screen.getByRole("button", { name: /用外部编辑器打开/ }));
    const menu = await screen.findByRole("menu");
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>("[role='menuitem']"),
    );
    expect(items[0]).toHaveTextContent("Zed");
    expect(items[0]).toHaveTextContent("上次使用");
  });

  it("supports choosing another app via the system dialog", async () => {
    installSkillApi({
      selectExternalEditorApp: vi.fn().mockResolvedValue("/Applications/Typora.app"),
    });
    const onOpened = vi.fn();
    await renderWithI18n(
      <SkillFileExternalEditorButton
        onOpened={onOpened}
        resolveFilePath={() => Promise.resolve("/repo/SKILL.md")}
      />,
      { language: "zh" },
    );
    fireEvent.click(screen.getByRole("button", { name: /用外部编辑器打开/ }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /选择其他应用/ }),
    );
    await waitFor(() => expect(onOpened).toHaveBeenCalled());
    expect(window.api.skill.openWithExternalEditor).toHaveBeenCalledWith({
      appPath: "/Applications/Typora.app",
      filePath: "/repo/SKILL.md",
    });
  });

  it("does not resolve a path until an editor is picked", async () => {
    const resolveFilePath = vi.fn(() => Promise.resolve("/repo/SKILL.md"));
    await renderWithI18n(
      <SkillFileExternalEditorButton
        onOpened={vi.fn()}
        resolveFilePath={resolveFilePath}
      />,
      { language: "zh" },
    );
    expect(resolveFilePath).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /用外部编辑器打开/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Zed/ }));
    await waitFor(() => expect(resolveFilePath).toHaveBeenCalledTimes(1));
  });
});
