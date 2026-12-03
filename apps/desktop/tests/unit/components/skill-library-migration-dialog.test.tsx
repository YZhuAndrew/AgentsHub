import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";
import { SkillLibraryMigrationDialog } from "../../../src/renderer/components/settings/SkillLibraryMigrationDialog";
import { ToastProvider } from "../../../src/renderer/components/ui/Toast";

const statusFixture = {
  ok: true as const,
  status: {
    journalStatus: null,
    migrationState: null,
    libraryActive: false,
    canResume: false,
    pendingBundles: 12,
    pendingBytes: 640 * 1024 * 1024,
    roots: [
      { id: "root-1", name: "lib", path: "/tmp/library" },
      { id: "root-2", name: "other", path: "/tmp/other" },
    ],
  },
};

function mockApi(options: {
  migrate?: ReturnType<typeof vi.fn>;
  addRoot?: ReturnType<typeof vi.fn>;
} = {}) {
  const migrate =
    options.migrate ??
    vi.fn().mockResolvedValue({
      ok: true,
      result: {
        status: "completed",
        migrated: 10,
        bound: 2,
        conflicted: 1,
        total: 13,
        conflicts: [{ skillId: "s-1", name: "writer", targetPath: ".prompthub-migration/x" }],
      },
    });
  const addRoot =
    options.addRoot ??
    vi.fn().mockResolvedValue({ ok: true, roots: [] });
  installWindowMocks({
    api: {
      skill: {
        library: {
          migrationStatus: vi.fn().mockResolvedValue(statusFixture),
          migrate,
          addRoot,
        },
      },
    },
  });
  return { migrate, addRoot };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("SkillLibraryMigrationDialog", () => {
  it("shows pending volume stats and the configured roots", async () => {
    mockApi();
    await renderWithI18n(
      <ToastProvider><SkillLibraryMigrationDialog onClose={vi.fn()} onMigrated={vi.fn()} /></ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByText(/待迁移 12 个技能副本/)).toBeInTheDocument();
    });
    expect(screen.getByText("/tmp/library")).toBeInTheDocument();
    expect(screen.getByText("/tmp/other")).toBeInTheDocument();
    const start = screen.getByRole("button", { name: "开始迁移" });
    expect(start).not.toBeDisabled();
  });

  it("runs the migration for the selected root and shows the summary", async () => {
    const { migrate } = mockApi();
    const onMigrated = vi.fn().mockResolvedValue(undefined);
    await renderWithI18n(
      <ToastProvider><SkillLibraryMigrationDialog onClose={vi.fn()} onMigrated={onMigrated} /></ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "开始迁移" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("radio", { name: /\/tmp\/other/ }));
    fireEvent.click(screen.getByRole("button", { name: "开始迁移" }));
    await waitFor(() => {
      expect(migrate).toHaveBeenCalledWith("root-2");
    });
    await waitFor(() => {
      expect(screen.getByTestId("skill-migration-result")).toHaveTextContent(
        "迁移完成：新迁入 10，绑定已有 2 / 共 13 个技能",
      );
    });
    expect(screen.getByText(/1 个技能进入待比对清单/)).toBeInTheDocument();
    expect(onMigrated).toHaveBeenCalledTimes(1);
  });

  it("adds a new root in place and refreshes the list", async () => {
    const { addRoot } = mockApi();
    await renderWithI18n(
      <ToastProvider><SkillLibraryMigrationDialog onClose={vi.fn()} onMigrated={vi.fn()} /></ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByPlaceholderText("/Users/you/Skills")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByPlaceholderText("/Users/you/Skills"), {
      target: { value: "/tmp/new-root" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    await waitFor(() => {
      expect(addRoot).toHaveBeenCalledWith("/tmp/new-root");
    });
  });

  it("surfaces the resume hint when an unfinished journal exists", async () => {
    mockApi();
    installWindowMocks({
      api: {
        skill: {
          library: {
            migrationStatus: vi.fn().mockResolvedValue({
              ok: true,
              status: {
                ...statusFixture.status,
                canResume: true,
                journalStatus: "in-progress" as const,
              },
            }),
            migrate: vi.fn(),
            addRoot: vi.fn(),
          },
        },
      },
    });
    await renderWithI18n(
      <ToastProvider><SkillLibraryMigrationDialog onClose={vi.fn()} onMigrated={vi.fn()} /></ToastProvider>,
      { language: "zh" },
    );
    await waitFor(() => {
      expect(screen.getByText(/未完成的迁移/)).toBeInTheDocument();
    });
  });
});
