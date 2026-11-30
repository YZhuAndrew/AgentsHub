import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SkillLibrarySettingsSection } from "../../../src/renderer/components/settings/SkillLibrarySettingsSection";
import { installWindowMocks } from "../../helpers/window";
import { renderWithI18n } from "../../helpers/i18n";

const libraryMock = vi.hoisted(() => ({
  getRoots: vi.fn(),
  addRoot: vi.fn(),
  removeRoot: vi.fn(),
  setDefaultRoot: vi.fn(),
  rescan: vi.fn(),
}));

const selectFolderMock = vi.fn();

function installMocks(): void {
  installWindowMocks({
    api: {
      skill: {
        library: libraryMock,
      },
    },
    electron: {
      selectFolder: selectFolderMock,
    },
  });
}

const ROOT_A = {
  id: "lib_aaa1111111",
  path: "/Users/demo/skills",
  addedAt: "2026-11-30",
};
const ROOT_B = {
  id: "lib_bbb2222222",
  path: "/Volumes/work/skills-work",
  addedAt: "2026-12-01",
};

const OK_SUMMARY = {
  scannedAt: 1,
  durationMs: 5,
  counts: {
    entries: 3,
    created: 0,
    moved: 0,
    markedMissing: 0,
    markedUnavailable: 0,
    ambiguous: 0,
    unrecognized: 0,
    unparsable: 0,
  },
  byRoot: [
    { rootId: ROOT_A.id, path: ROOT_A.path, status: "ok", entryCount: 3 },
  ],
};

describe("SkillLibrarySettingsSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    installMocks();
    libraryMock.getRoots.mockResolvedValue({ ok: true, roots: [] });
    libraryMock.rescan.mockResolvedValue({
      ok: true,
      roots: [],
      summary: OK_SUMMARY,
    });
  });

  it("shows the guide state when no root is configured", async () => {
    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });
    await waitFor(() => {
      expect(screen.getByText("尚未设置技能库目录")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: "添加目录" }),
    ).toBeInTheDocument();
    expect(libraryMock.rescan).not.toHaveBeenCalled();
  });

  it("lists roots with default badge, per-root counts, and refresh action", async () => {
    libraryMock.getRoots.mockResolvedValue({
      ok: true,
      roots: [ROOT_A, ROOT_B],
    });
    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });

    await waitFor(() => {
      expect(screen.getByText(ROOT_A.path)).toBeInTheDocument();
    });
    expect(screen.getByText(ROOT_B.path)).toBeInTheDocument();
    expect(screen.getByText("默认")).toBeInTheDocument();
    expect(screen.getByText("3 个技能")).toBeInTheDocument();
    expect(libraryMock.rescan).toHaveBeenCalledTimes(1);
  });

  it("adds a root chosen via the folder dialog and refreshes", async () => {
    selectFolderMock.mockResolvedValue("/Users/demo/new-lib");
    libraryMock.addRoot.mockResolvedValue({
      ok: true,
      roots: [
        ROOT_A,
        { id: "lib_ccc3333333", path: "/Users/demo/new-lib", addedAt: "" },
      ],
      summary: OK_SUMMARY,
    });
    libraryMock.getRoots
      .mockResolvedValueOnce({ ok: true, roots: [] })
      .mockResolvedValueOnce({
        ok: true,
        roots: [{ id: "lib_ccc3333333", path: "/Users/demo/new-lib", addedAt: "" }],
      });

    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });
    fireEvent.click(screen.getByRole("button", { name: "添加目录" }));

    await waitFor(() => {
      expect(libraryMock.addRoot).toHaveBeenCalledWith("/Users/demo/new-lib");
    });
    await waitFor(() => {
      expect(screen.getByText("/Users/demo/new-lib")).toBeInTheDocument();
    });
  });

  it("surfaces a validation failure without clearing the list", async () => {
    selectFolderMock.mockResolvedValue("/Users/demo/new-lib");
    libraryMock.addRoot.mockResolvedValue({
      ok: false,
      errorCode: "platform-conflict",
      detail: "overlaps claude skills dir",
    });
    libraryMock.getRoots.mockResolvedValue({
      ok: true,
      roots: [ROOT_A],
    });

    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });
    await waitFor(() => {
      expect(screen.getByText(ROOT_A.path)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "添加目录" }));

    await waitFor(() => {
      expect(
        screen.getByText("与某个工具的技能目录重叠"),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(ROOT_A.path)).toBeInTheDocument();
  });

  it("removes a root only after confirmation and keeps files (mocked)", async () => {
    libraryMock.getRoots.mockResolvedValue({
      ok: true,
      roots: [ROOT_A],
    });
    libraryMock.removeRoot.mockResolvedValue({
      ok: true,
      roots: [],
      summary: { ...OK_SUMMARY, byRoot: [] },
    });

    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });
    await waitFor(() => {
      expect(screen.getByText(ROOT_A.path)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "移除" }));

    // Confirmation prompt appears first; removal is not sent yet.
    await waitFor(() => {
      expect(
        screen.getByText("只从管理列表移除，不会删除目录内的任何文件。"),
      ).toBeInTheDocument();
    });
    expect(libraryMock.removeRoot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "确认移除" }));
    await waitFor(() => {
      expect(libraryMock.removeRoot).toHaveBeenCalledWith(ROOT_A.id);
    });
  });
  it("moves a root to default via the set-default action", async () => {
    libraryMock.getRoots.mockResolvedValue({
      ok: true,
      roots: [ROOT_A, ROOT_B],
    });
    libraryMock.setDefaultRoot.mockResolvedValue({
      ok: true,
      roots: [ROOT_B, ROOT_A],
    });

    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });
    await waitFor(() => {
      expect(screen.getByText(ROOT_B.path)).toBeInTheDocument();
    });

    const row = screen.getByText(ROOT_B.path).closest("[data-root-row]");
    expect(row).not.toBeNull();
    fireEvent.click(
      within(row as HTMLElement).getByRole("button", {
        name: "设为默认",
      }),
    );
    await waitFor(() => {
      expect(libraryMock.setDefaultRoot).toHaveBeenCalledWith(ROOT_B.id);
    });
    // After reorder, ROOT_B is first and owns the default badge.
    await waitFor(() => {
      const rows = screen.getAllByTestId("root-row-default");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveTextContent("skills-work");
    });
  });

  it("marks an unavailable root from the rescan status", async () => {
    libraryMock.getRoots.mockResolvedValue({
      ok: true,
      roots: [ROOT_A],
    });
    libraryMock.rescan.mockResolvedValue({
      ok: true,
      roots: [ROOT_A],
      summary: {
        ...OK_SUMMARY,
        byRoot: [
          {
            rootId: ROOT_A.id,
            path: ROOT_A.path,
            status: "unavailable",
            entryCount: 0,
          },
        ],
      },
    });

    await renderWithI18n(<SkillLibrarySettingsSection />, { language: "zh" });
    await waitFor(() => {
      expect(screen.getByText("目录不可用")).toBeInTheDocument();
    });
  });
});
