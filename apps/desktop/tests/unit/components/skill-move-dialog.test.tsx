import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { createSkillFixture } from "../../fixtures/skills";
import { ToastProvider } from "../../../src/renderer/components/ui/Toast";
import { SkillMoveDialog } from "../../../src/renderer/components/skill/SkillMoveDialog";

const skill = createSkillFixture({
  id: "skill-move-1",
  name: "writer",
  library_root_id: "root-a",
  library_path: "writer",
  repo_kind: "plain",
  local_repo_path: "/tmp/library-a/writer",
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

function setup(options: {
  move?: ReturnType<typeof vi.fn>;
  preview?: ReturnType<typeof vi.fn>;
} = {}) {
  const move =
    options.move ??
    vi.fn().mockResolvedValue({
      ok: true,
      result: {
        status: "moved",
        unitPath: "/tmp/library-a/writer",
        targetPath: "/tmp/library-b/writer",
        affectedSkillIds: ["skill-move-1"],
      },
    });
  const preview =
    options.preview ??
    vi.fn().mockResolvedValue({
      ok: true,
      preview: {
        unitPath: "/tmp/library-a/writer",
        targetPath: "/tmp/library-b/writer",
        affectedSkillIds: ["skill-move-1"],
        affectedSkillNames: ["writer"],
      },
    });
  installWindowMocks({
    api: {
      skill: {
        library: {
          migrationStatus: vi.fn().mockResolvedValue(statusFixture),
          previewMove: preview,
          move,
        },
      },
    },
  });
  return { move, preview };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("SkillMoveDialog", () => {
  it("shows the affected skill list before confirming", async () => {
    setup();
    await renderWithI18n(
      <ToastProvider>
        <SkillMoveDialog skill={skill} onClose={vi.fn()} onMigrated={vi.fn()} />
      </ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByTestId("skill-move-affected")).toBeInTheDocument();
    });
    expect(screen.getByTestId("skill-move-affected")).toHaveTextContent(
      "writer",
    );
    expect(screen.getByText(/移动单元/)).toBeInTheDocument();
    expect(screen.getByText(/目标位置/)).toBeInTheDocument();
  });

  it("runs the move for the selected root", async () => {
    const { move } = setup();
    const onMoved = vi.fn().mockResolvedValue(undefined);
    await renderWithI18n(
      <ToastProvider>
        <SkillMoveDialog skill={skill} onClose={vi.fn()} onMoved={onMoved} />
      </ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: /\/tmp\/library-b/ }))
        .toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("radio", { name: /\/tmp\/library-b/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "移动" })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "移动" }));
    await waitFor(() => {
      expect(move).toHaveBeenCalledWith({
        skillId: "skill-move-1",
        targetRootId: "root-b",
      });
    });
    await waitFor(() => {
      expect(onMoved).toHaveBeenCalledTimes(1);
    });
  });

  it("surfaces TARGET_CONFLICT with its own message", async () => {
    setup({
      move: vi.fn().mockResolvedValue({
        ok: false,
        errorCode: "TARGET_CONFLICT",
        detail: "target exists",
      }),
    });
    await renderWithI18n(
      <ToastProvider>
        <SkillMoveDialog skill={skill} onClose={vi.fn()} onMigrated={vi.fn()} />
      </ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: /\/tmp\/library-b/ }))
        .toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("radio", { name: /\/tmp\/library-b/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "移动" })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "移动" }));
    await waitFor(() => {
      expect(screen.getByTestId("skill-move-error")).toHaveTextContent(
        "目标位置已有同名目录",
      );
    });
  });

  it("surfaces BUSY with its own message", async () => {
    setup({
      move: vi.fn().mockResolvedValue({
        ok: false,
        errorCode: "BUSY",
        detail: "operation in progress",
      }),
    });
    await renderWithI18n(
      <ToastProvider>
        <SkillMoveDialog skill={skill} onClose={vi.fn()} onMigrated={vi.fn()} />
      </ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: /\/tmp\/library-b/ }))
        .toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("radio", { name: /\/tmp\/library-b/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "移动" })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "移动" }));
    await waitFor(() => {
      expect(screen.getByTestId("skill-move-error")).toHaveTextContent(
        "进行中的操作",
      );
    });
  });
});
