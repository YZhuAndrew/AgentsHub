import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorLogWidget } from "../../../src/renderer/components/ui/ErrorLogWidget";
import {
  ToastProvider,
  useToast,
} from "../../../src/renderer/components/ui/Toast";
import {
  resetErrorLogStore,
  useErrorLogStore,
} from "../../../src/renderer/stores/error-log.store";
import { renderWithI18n } from "../../helpers/i18n";

function ToastTriggers() {
  const { showToast } = useToast();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          showToast("导入失败", "error", false, {
            detail: "git clone: network unreachable",
          })
        }
      >
        fire-error
      </button>
      <button type="button" onClick={() => showToast("已保存", "success")}>
        fire-success
      </button>
    </>
  );
}

async function mountWidget() {
  return renderWithI18n(
    <ToastProvider>
      <ToastTriggers />
      <ErrorLogWidget />
    </ToastProvider>,
    { language: "en" },
  );
}

describe("ErrorLogWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetErrorLogStore();
  });

  it("records error toasts into the log with their detail, but not successes", async () => {
    const view = await mountWidget();

    await act(async () => {
      fireEvent.click(screen.getByText("fire-error"));
      fireEvent.click(screen.getByText("fire-success"));
    });

    await waitFor(() => {
      expect(useErrorLogStore.getState().entries).toHaveLength(1);
    });
    expect(useErrorLogStore.getState().entries[0]).toMatchObject({
      message: "导入失败",
      detail: "git clone: network unreachable",
      level: "error",
    });
    expect(useErrorLogStore.getState().unreadCount).toBe(1);
    expect(view.getByTestId("error-log-unread-count")).toHaveTextContent("1");
  });

  it("opens the panel, lists entries, and marks them read", async () => {
    const view = await mountWidget();
    act(() => {
      useErrorLogStore.getState().addError({
        level: "error",
        message: "boom",
        detail: "stack-line",
      });
    });
    expect(view.getByTestId("error-log-unread-count")).toHaveTextContent("1");

    await act(async () => {
      fireEvent.click(view.getByTestId("error-log-button"));
    });

    await waitFor(() => {
      expect(useErrorLogStore.getState().unreadCount).toBe(0);
    });
    expect(screen.getByTestId("error-log-entry-message")).toHaveTextContent(
      "boom",
    );
    expect(screen.getByTestId("error-log-entry-detail")).toHaveTextContent(
      "stack-line",
    );
    expect(
      screen.queryByTestId("error-log-unread-count"),
    ).not.toBeInTheDocument();
  });

  it("copies message and detail to the clipboard from the panel", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    useErrorLogStore.getState().addError({
      level: "error",
      message: "install failed",
      detail: "EPERM: symlink",
    });

    const view = await renderWithI18n(<ErrorLogWidget />, { language: "en" });
    await act(async () => {
      fireEvent.click(view.getByTestId("error-log-button"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("error-log-copy"));
    });

    expect(writeText).toHaveBeenCalledWith("install failed\nEPERM: symlink");
  });

  it("clears the log from the panel", async () => {
    useErrorLogStore.getState().addError({ level: "warning", message: "w" });

    const view = await renderWithI18n(<ErrorLogWidget />, { language: "en" });
    await act(async () => {
      fireEvent.click(view.getByTestId("error-log-button"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("error-log-clear"));
    });

    expect(useErrorLogStore.getState().entries).toHaveLength(0);
    expect(useErrorLogStore.getState().unreadCount).toBe(0);
  });
});
