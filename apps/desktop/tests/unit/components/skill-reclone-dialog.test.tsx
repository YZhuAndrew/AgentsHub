import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { createSkillFixture } from "../../fixtures/skills";
import { ToastProvider } from "../../../src/renderer/components/ui/Toast";
import { SkillRecloneDialog } from "../../../src/renderer/components/skill/SkillRecloneDialog";

const skill = createSkillFixture({
  id: "skill-reclone-1",
  name: "writer",
  library_state: "missing",
  library_path: "writer",
  repo_kind: "git",
  source_url: "https://github.com/example/writer",
});

const statusFixture = {
  ok: true as const,
  status: {
    journalStatus: null,
    migrationState: "completed",
    libraryActive: true,
    canResume: false,
    pendingBundles: 0,
    pendingBytes: 0,
    roots: [
      { id: "root-a", name: "lib-a", path: "/tmp/library-a" },
      { id: "root-b", name: "lib-b", path: "/tmp/library-b" },
    ],
  },
};

function setup(options: { reclone?: ReturnType<typeof vi.fn> } = {}) {
  const reclone =
    options.reclone ??
    vi.fn().mockResolvedValue({
      ok: true,
      result: {
        status: "rebound",
        skillId: "skill-reclone-1",
        rootId: "root-b",
        repoName: "writer",
        libraryPath: "writer",
      },
    });
  installWindowMocks({
    api: {
      skill: {
        library: {
          migrationStatus: vi.fn().mockResolvedValue(statusFixture),
          reclone,
        },
      },
    },
  });
  return { reclone };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("SkillRecloneDialog", () => {
  it("lists library roots and reclones into the chosen one", async () => {
    const { reclone } = setup();
    const onRecloned = vi.fn();
    await renderWithI18n(
      <ToastProvider>
        <SkillRecloneDialog
          skill={skill}
          onClose={vi.fn()}
          onRecloned={onRecloned}
        />
      </ToastProvider>,
      { language: "zh" },
    );

    await waitFor(() => {
      expect(screen.getByTestId("skill-reclone-roots")).toBeInTheDocument();
    });
    // The second root is selectable; confirm runs the re-clone against it.
    fireEvent.click(screen.getByRole("radio", { name: /lib-b/ }));
    fireEvent.click(screen.getByRole("button", { name: "克隆" }));

    await waitFor(() => {
      expect(reclone).toHaveBeenCalledWith({
        skillId: "skill-reclone-1",
        targetRootId: "root-b",
      });
    });
    await waitFor(() => {
      expect(onRecloned).toHaveBeenCalled();
    });
  });

  it("explains a target conflict and keeps the dialog open", async () => {
    setup({
      reclone: vi.fn().mockResolvedValue({
        ok: false,
        errorCode: "target-conflict",
        detail: "install ended with target-conflict",
      }),
    });
    const onClose = vi.fn();
    await renderWithI18n(
      <ToastProvider>
        <SkillRecloneDialog
          skill={skill}
          onClose={onClose}
          onRecloned={vi.fn()}
        />
      </ToastProvider>,
      { language: "zh" },
    );

    await waitFor(() => {
      expect(screen.getByTestId("skill-reclone-roots")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "克隆" }));

    await waitFor(() => {
      expect(screen.getByTestId("skill-reclone-error")).toHaveTextContent(
        "同名目录",
      );
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
