/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import { renderWithI18n } from "../../helpers/i18n";
import { useDeployDirtyOverwrite } from "../../../src/renderer/components/skill/use-deploy-dirty-overwrite";
import { extractDeployDirtyTarget } from "../../../src/renderer/services/skill-deploy-dirty-target";

const dirtyTarget = {
  targetPath: "/platform/skills/demo-skill",
  targetFingerprint: "aaa",
  canonicalFingerprint: "bbb",
};

function TestConsumer({
  onResolved,
  forceInstall,
}: {
  onResolved: (outcome: "resolved-true" | "resolved-false" | "rejected") => void;
  forceInstall: () => Promise<unknown>;
}) {
  const { requestDirtyOverwrite, renderDirtyOverwriteDialog } =
    useDeployDirtyOverwrite();
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          void requestDirtyOverwrite(dirtyTarget, forceInstall).then(
            (value) =>
              onResolved(value ? "resolved-true" : "resolved-false"),
            () => onResolved("rejected"),
          );
        }}
      >
        request
      </button>
      {renderDirtyOverwriteDialog()}
    </div>
  );
}

describe("useDeployDirtyOverwrite", () => {
  it("runs the forced install and resolves true when the user confirms", async () => {
    const forceInstall = vi.fn().mockResolvedValue(undefined);
    const onResolved = vi.fn();
    await renderWithI18n(
      <TestConsumer forceInstall={forceInstall} onResolved={onResolved} />,
    );

    fireEvent.click(screen.getByText("request"));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("/platform/skills/demo-skill");

    fireEvent.click(screen.getByRole("button", { name: "Overwrite" }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledWith("resolved-true"));
    expect(forceInstall).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps the modified copy and resolves false when the user cancels", async () => {
    const forceInstall = vi.fn().mockResolvedValue(undefined);
    const onResolved = vi.fn();
    await renderWithI18n(
      <TestConsumer forceInstall={forceInstall} onResolved={onResolved} />,
    );

    fireEvent.click(screen.getByText("request"));
    await screen.findByRole("alertdialog");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(onResolved).toHaveBeenCalledWith("resolved-false"),
    );
    expect(forceInstall).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("rejects with the force install error and closes the dialog", async () => {
    const failure = new Error("copy failed");
    const forceInstall = vi.fn().mockRejectedValue(failure);
    const onResolved = vi.fn();
    await renderWithI18n(
      <TestConsumer forceInstall={forceInstall} onResolved={onResolved} />,
    );

    fireEvent.click(screen.getByText("request"));
    await screen.findByRole("alertdialog");

    fireEvent.click(screen.getByRole("button", { name: "Overwrite" }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledWith("rejected"));
    expect(forceInstall).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("extractDeployDirtyTarget", () => {
  it("extracts a valid dirty target payload", () => {
    expect(extractDeployDirtyTarget({ dirtyTarget })).toEqual(dirtyTarget);
  });

  it("returns undefined for void, malformed, and path-less results", () => {
    expect(extractDeployDirtyTarget(undefined)).toBeUndefined();
    expect(extractDeployDirtyTarget(null)).toBeUndefined();
    expect(extractDeployDirtyTarget("nope")).toBeUndefined();
    expect(extractDeployDirtyTarget({})).toBeUndefined();
    expect(extractDeployDirtyTarget({ dirtyTarget: null })).toBeUndefined();
    expect(
      extractDeployDirtyTarget({ dirtyTarget: { targetPath: "" } }),
    ).toBeUndefined();
  });
});
