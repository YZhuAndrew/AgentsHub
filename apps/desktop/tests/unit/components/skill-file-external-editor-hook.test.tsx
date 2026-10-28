import { act } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSkillFileExternalEditor } from "../../../src/renderer/components/skill/useSkillFileExternalEditor";

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

type ChangeListener = (event: { path: string }) => void;

function setupWindowApi() {
  let changeListener: ChangeListener | null = null;
  const stopWatch = vi.fn();
  const getRepoPath = vi.fn().mockResolvedValue("/repo");
  (window as never as Record<string, unknown>).api = {
    skill: {
      getRepoPath,
      stopExternalEditorWatch: stopWatch,
      onExternalEditorFileChanged: vi.fn((listener: ChangeListener) => {
        changeListener = listener;
        return () => {
          changeListener = null;
        };
      }),
    },
  };
  return {
    getRepoPath,
    stopWatch,
    emitChange: (path: string) => changeListener?.({ path }),
  };
}

function renderEditorHook(
  overrides: {
    modifiedFiles?: Record<string, string>;
    localPath?: string;
    enabled?: boolean;
  } = {},
) {
  let modifiedFiles = overrides.modifiedFiles ?? {};
  const loadFileContent = vi.fn().mockResolvedValue(undefined);
  const discardLocalEdits = vi.fn();
  const onSave = vi.fn();
  const utils = renderHook(() =>
    useSkillFileExternalEditor({
      enabled: overrides.enabled ?? true,
      localPath: overrides.localPath,
      skillId: "skill-1",
      getEditingState: () => ({
        selectedFile: "SKILL.md",
        modifiedFiles,
      }),
      loadFileContent,
      discardLocalEdits,
      onSave,
    }),
  );
  return {
    ...utils,
    loadFileContent,
    discardLocalEdits,
    onSave,
    setModifiedFiles(next: Record<string, string>) {
      modifiedFiles = next;
      utils.rerender();
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useSkillFileExternalEditor", () => {
  it("resolves the absolute file path from the repo path", async () => {
    const api = setupWindowApi();
    const { result } = renderEditorHook();
    const path = await result.current.resolveFilePath();
    expect(path).toBe("/repo/SKILL.md");
    expect(api.getRepoPath).toHaveBeenCalledWith("skill-1");
  });

  it("uses the provided localPath without querying the repo path", async () => {
    const api = setupWindowApi();
    const { result } = renderEditorHook({ localPath: "/external/copy" });
    const path = await result.current.resolveFilePath();
    expect(path).toBe("/external/copy/SKILL.md");
    expect(api.getRepoPath).not.toHaveBeenCalled();
  });

  it("starts a session on open and stops the previous one when switching files", () => {
    const api = setupWindowApi();
    const { result } = renderEditorHook();
    act(() => result.current.handleOpened("Typora", "/repo/old.md"));
    act(() => result.current.handleOpened("Zed", "/repo/SKILL.md"));
    expect(api.stopWatch).toHaveBeenCalledWith("/repo/old.md");
    expect(result.current.editorName).toBe("Zed");
  });

  it("force-reloads and notifies on an external save when not dirty", async () => {
    const api = setupWindowApi();
    const utils = renderEditorHook();
    act(() => utils.result.current.handleOpened("Typora", "/repo/SKILL.md"));
    act(() => api.emitChange("/repo/SKILL.md"));
    await waitFor(() =>
      expect(utils.loadFileContent).toHaveBeenCalledWith("SKILL.md", {
        force: true,
      }),
    );
    expect(utils.result.current.conflict).toBe(false);
    expect(utils.onSave).toHaveBeenCalled();
  });

  it("flags a conflict instead of reloading when the file is dirty", async () => {
    const api = setupWindowApi();
    const utils = renderEditorHook({
      modifiedFiles: { "SKILL.md": "local draft" },
    });
    act(() => utils.result.current.handleOpened("Typora", "/repo/SKILL.md"));
    act(() => api.emitChange("/repo/SKILL.md"));
    await waitFor(() => expect(utils.result.current.conflict).toBe(true));
    expect(utils.loadFileContent).not.toHaveBeenCalled();
  });

  it("accepting the external version discards local edits and reloads", async () => {
    const api = setupWindowApi();
    const utils = renderEditorHook({
      modifiedFiles: { "SKILL.md": "local draft" },
    });
    act(() => utils.result.current.handleOpened("Typora", "/repo/SKILL.md"));
    act(() => api.emitChange("/repo/SKILL.md"));
    await waitFor(() => expect(utils.result.current.conflict).toBe(true));
    act(() => utils.result.current.acceptExternalVersion());
    expect(utils.discardLocalEdits).toHaveBeenCalledWith("SKILL.md");
    expect(utils.loadFileContent).toHaveBeenCalledWith("SKILL.md", {
      force: true,
    });
    expect(utils.onSave).toHaveBeenCalled();
    expect(utils.result.current.conflict).toBe(false);
  });

  it("ignores change events for other paths and stops the session on unmount", async () => {
    const api = setupWindowApi();
    const utils = renderEditorHook();
    act(() => utils.result.current.handleOpened("Typora", "/repo/SKILL.md"));
    act(() => api.emitChange("/repo/other.md"));
    await waitFor(() => expect(utils.loadFileContent).not.toHaveBeenCalled());
    utils.unmount();
    expect(api.stopWatch).toHaveBeenCalledWith("/repo/SKILL.md");
  });

  it("reports unavailable when disabled", () => {
    setupWindowApi();
    const { result } = renderEditorHook({ enabled: false });
    expect(result.current.available).toBe(false);
  });
});
