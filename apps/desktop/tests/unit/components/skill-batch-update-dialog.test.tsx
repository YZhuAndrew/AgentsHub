import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SkillBatchUpdateDialog } from "../../../src/renderer/components/skill/SkillBatchUpdateDialog";
import type { RegistrySkillUpdateCheck } from "../../../src/renderer/services/skill-store-update";
import type { SkillBatchUpdateSummary } from "../../../src/renderer/stores/skill/skill-store-types";
import { createSkillFixture } from "../../fixtures/skills";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";

const showToastMock = vi.fn();

// The dialog reads rows and the batch action from the skill store; keep a
// mutable state object the test controls per case.
const storeState: {
  skills: ReturnType<typeof createSkillFixture>[];
  skillUpdateStatuses: Record<string, RegistrySkillUpdateCheck>;
  batchUpdateSelectedSkills: ReturnType<typeof vi.fn>;
} = {
  skills: [],
  skillUpdateStatuses: {},
  batchUpdateSelectedSkills: vi.fn(),
};

vi.mock("../../../src/renderer/stores/skill.store", () => ({
  useSkillStore: (selector: (state: typeof storeState) => unknown) =>
    selector(storeState),
}));

vi.mock("../../../src/renderer/components/ui/Toast", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

function makeCheck(
  skillId: string,
  status: RegistrySkillUpdateCheck["status"],
  overrides: Partial<RegistrySkillUpdateCheck> = {},
): RegistrySkillUpdateCheck {
  return {
    status,
    skillId,
    registrySkill: { slug: skillId, name: skillId, version: "2.0.0" } as never,
    remoteHash: "h",
    remoteContent: "",
    localModified: false,
    remoteChanged: status === "update-available",
    shouldInitializeBaseline: false,
    hasStaleTargets: false,
    ...overrides,
  };
}

function resetStore(
  skills: ReturnType<typeof createSkillFixture>[],
  statuses: Record<string, RegistrySkillUpdateCheck>,
) {
  storeState.skills = skills;
  storeState.skillUpdateStatuses = statuses;
  storeState.batchUpdateSelectedSkills = vi.fn();
}

function summaryFixture(
  itemResults: SkillBatchUpdateSummary["itemResults"],
): SkillBatchUpdateSummary {
  return {
    succeeded: itemResults
      .filter((item) => item.status === "updated")
      .map((item) => item.skillId),
    failed: itemResults
      .filter((item) => item.status !== "updated")
      .map((item) => item.skillId),
    itemResults,
  };
}

describe("SkillBatchUpdateDialog list phase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installWindowMocks();
    resetStore([], {});
  });

  it("lists update-available and conflict rows, default-selecting only update-available", async () => {
    resetStore(
      [
        createSkillFixture({ id: "s1", name: "alpha", version: "1.0.0" }),
        createSkillFixture({ id: "s2", name: "beta", version: "3.0.0" }),
        createSkillFixture({ id: "s3", name: "gamma", version: "2.0.0" }),
      ],
      {
        s1: makeCheck("s1", "update-available"),
        // up-to-date rows never appear on the list
        s2: makeCheck("s2", "up-to-date"),
        s3: makeCheck("s3", "conflict"),
      },
    );

    await renderWithI18n(<SkillBatchUpdateDialog onClose={onCloseMock} />, {
      language: "en",
    });

    const alphaRow = screen.getByTestId("batch-update-row-s1");
    expect(alphaRow).toHaveAttribute("aria-pressed", "true");
    // beta is up-to-date and filtered out entirely
    expect(screen.queryByTestId("batch-update-row-s2")).toBeNull();
    // gamma conflicts and is not selectable until overwrite is enabled
    const gammaRow = screen.getByTestId("batch-update-row-s3");
    expect(gammaRow).toHaveAttribute("aria-pressed", "false");
    expect(gammaRow).toBeDisabled();
    expect(screen.getByText("Needs individual confirmation")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Update selected \(1\)/ }),
    ).toBeEnabled();
  });

  it("shows the empty state when no check found updates", async () => {
    await renderWithI18n(<SkillBatchUpdateDialog onClose={onCloseMock} />, {
      language: "en",
    });
    expect(screen.getByText("No updates available")).toBeInTheDocument();
  });

  it("renders a single version when the source carries no target version", async () => {
    resetStore(
      [createSkillFixture({ id: "s1", name: "alpha", version: "1.0.0" })],
      {
        s1: makeCheck("s1", "update-available", {
          registrySkill: { slug: "s1", name: "s1" } as never,
        }),
      },
    );

    await renderWithI18n(<SkillBatchUpdateDialog onClose={onCloseMock} />, {
      language: "en",
    });

    const rowText = screen.getByTestId("batch-update-row-s1").textContent ?? "";
    expect(rowText).toContain("v1.0.0");
    expect(rowText).not.toContain("v?");
    expect(rowText).not.toContain("vsource");
  });

  it("honors an explicit preselection even when it is empty", async () => {
    resetStore(
      [
        createSkillFixture({ id: "s1", name: "alpha" }),
        createSkillFixture({ id: "s2", name: "beta" }),
      ],
      {
        s1: makeCheck("s1", "update-available"),
        s2: makeCheck("s2", "update-available"),
      },
    );

    await renderWithI18n(
      <SkillBatchUpdateDialog preselectedSkillIds={[]} onClose={onCloseMock} />,
      { language: "en" },
    );

    expect(screen.getByTestId("batch-update-row-s1")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("batch-update-row-s2")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      screen.getByRole("button", { name: /Update selected \(0\)/ }),
    ).toBeDisabled();
  });

  it("preselects only the skills passed by the batch selection bar", async () => {
    resetStore(
      [
        createSkillFixture({ id: "s1", name: "alpha" }),
        createSkillFixture({ id: "s2", name: "beta" }),
      ],
      {
        s1: makeCheck("s1", "update-available"),
        s2: makeCheck("s2", "update-available"),
      },
    );

    await renderWithI18n(
      <SkillBatchUpdateDialog
        preselectedSkillIds={["s2"]}
        onClose={onCloseMock}
      />,
      { language: "en" },
    );

    expect(screen.getByTestId("batch-update-row-s1")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("batch-update-row-s2")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("gates conflict rows behind the overwrite checkbox and forwards the option", async () => {
    resetStore(
      [
        createSkillFixture({ id: "s1", name: "alpha" }),
        createSkillFixture({ id: "s3", name: "gamma" }),
      ],
      {
        s1: makeCheck("s1", "update-available"),
        s3: makeCheck("s3", "local-modified"),
      },
    );
    storeState.batchUpdateSelectedSkills.mockResolvedValue(
      summaryFixture([{ skillId: "s1", skillName: "alpha", status: "updated" }]),
    );
    const onClose = vi.fn();

    await renderWithI18n(
      <SkillBatchUpdateDialog onClose={onClose} />,
      { language: "en" },
    );

    expect(screen.getByTestId("batch-update-row-s3")).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox"));
    const gammaRow = screen.getByTestId("batch-update-row-s3");
    expect(gammaRow).toBeEnabled();
    fireEvent.click(gammaRow);
    expect(gammaRow).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(
      screen.getByRole("button", { name: /Update selected \(2\)/ }),
    );

    await waitFor(() => {
      expect(storeState.batchUpdateSelectedSkills).toHaveBeenCalledTimes(1);
    });
    const [ids, options] = storeState.batchUpdateSelectedSkills.mock
      .calls[0] as [string[], { overwriteLocalChanges?: boolean }];
    expect(ids).toEqual(["s1", "s3"]);
    expect(options.overwriteLocalChanges).toBe(true);
  });
});

describe("SkillBatchUpdateDialog running and result phases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installWindowMocks();
    resetStore(
      [createSkillFixture({ id: "s1", name: "alpha", version: "1.0.0" })],
      { s1: makeCheck("s1", "update-available") },
    );
  });

  it("shows live batch progress and auto-closes when everything succeeds", async () => {
    let capturedOnProgress:
      | ((progress: {
          index: number;
          total: number;
          skillId: string;
          requestId: string;
        }) => void)
      | undefined;
    let resolveRun: ((summary: SkillBatchUpdateSummary) => void) | undefined;
    storeState.batchUpdateSelectedSkills.mockImplementation(
      (_ids: string[], options: { onProgress?: typeof capturedOnProgress }) => {
        capturedOnProgress = options.onProgress;
        return new Promise<SkillBatchUpdateSummary>((resolve) => {
          resolveRun = resolve;
        });
      },
    );
    const onClose = vi.fn();

    await renderWithI18n(<SkillBatchUpdateDialog onClose={onClose} />, {
      language: "en",
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Update selected \(1\)/ }),
    );

    await waitFor(() => {
      expect(capturedOnProgress).toBeDefined();
    });
    await act(async () => {
      capturedOnProgress?.({
        index: 0,
        total: 1,
        skillId: "s1",
        requestId: "req-1",
      });
      await Promise.resolve();
    });
    expect(screen.getByText("Updating 1/1...")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      resolveRun?.(
        summaryFixture([
          { skillId: "s1", skillName: "alpha", status: "updated" },
        ]),
      );
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(showToastMock).toHaveBeenCalledWith("Updated 1 skill(s)", "success");
  });

  it("keeps the dialog open on failure and shows the per-item reason", async () => {
    storeState.batchUpdateSelectedSkills.mockResolvedValue(
      summaryFixture([
        {
          skillId: "s1",
          skillName: "alpha",
          status: "failed",
          reason: "clone timeout",
        },
      ]),
    );
    const onClose = vi.fn();

    await renderWithI18n(<SkillBatchUpdateDialog onClose={onClose} />, {
      language: "en",
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Update selected \(1\)/ }),
    );

    await waitFor(() => {
      expect(screen.getByText("Update Results")).toBeInTheDocument();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("clone timeout")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(showToastMock).toHaveBeenCalledWith(
      expect.stringContaining("1 skill(s) failed to update"),
      "error",
    );
  });

  it("marks safety-review-required items as needs-confirmation instead of failed", async () => {
    storeState.batchUpdateSelectedSkills.mockResolvedValue(
      summaryFixture([
        {
          skillId: "s1",
          skillName: "alpha",
          status: "safety-review-required",
        },
      ]),
    );
    const onClose = vi.fn();

    await renderWithI18n(<SkillBatchUpdateDialog onClose={onClose} />, {
      language: "en",
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Update selected \(1\)/ }),
    );

    await waitFor(() => {
      expect(screen.getByText("Needs confirmation")).toBeInTheDocument();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith(
      expect.stringContaining("need individual confirmation"),
      "warning",
    );
  });

  it("surfaces a thrown batch error through the error toast", async () => {
    storeState.batchUpdateSelectedSkills.mockRejectedValue(
      new Error("store exploded"),
    );
    const onClose = vi.fn();

    await renderWithI18n(<SkillBatchUpdateDialog onClose={onClose} />, {
      language: "en",
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Update selected \(1\)/ }),
    );

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        expect.stringContaining("store exploded"),
        "error",
      );
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});

function onCloseMock() {
  // placeholder for required prop in default renders
}
