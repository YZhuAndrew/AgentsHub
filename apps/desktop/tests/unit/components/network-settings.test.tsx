import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { NetworkSettings } from "../../../src/renderer/components/settings/NetworkSettings";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { renderWithI18n } from "../../helpers/i18n";

const showToastMock = vi.fn();

vi.mock("../../../src/renderer/components/ui/Toast", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("../../../src/renderer/components/ui/Toast")
  >();
  return {
    ...actual,
    useToast: () => ({ showToast: showToastMock }),
  };
});

describe("NetworkSettings", () => {
  beforeEach(() => {
    (window.api as unknown as { settings: Record<string, unknown> }).settings =
      {
        set: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue({}),
      };

    useSettingsStore.getState().setNetworkProxy({ mode: "system" });
    useSettingsStore.getState().setUseUpdateMirror(false);
    showToastMock.mockClear();
  });

  it("shows network proxy and mirror source controls", async () => {
    const user = userEvent.setup();
    await renderWithI18n(<NetworkSettings />, { language: "en" });

    expect(
      screen.getByRole("heading", { name: "Network Proxy" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Mirror Source" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "Proxy host" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Proxy Mode" }));
    await user.click(screen.getByRole("option", { name: "Manual proxy" }));

    expect(screen.getByRole("textbox", { name: "Proxy host" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Bypass hosts" })).toBeInTheDocument();
    expect(useSettingsStore.getState().networkProxy.mode).toBe("manual");

    await user.click(screen.getByRole("switch", { name: "Use Mirror Source" }));

    expect(useSettingsStore.getState().useUpdateMirror).toBe(true);
  });

  it("fills the detected local proxy into host and port", async () => {
    const user = userEvent.setup();
    (window.api as unknown as { settings: Record<string, unknown> }).settings =
      {
        set: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue({}),
        detectLocalProxy: vi
          .fn()
          .mockResolvedValue({ proxyUrl: "http://127.0.0.1:7890" }),
      };
    useSettingsStore.getState().setNetworkProxy({ mode: "manual" });

    await renderWithI18n(<NetworkSettings />, { language: "en" });

    await user.click(screen.getByRole("button", { name: "Detect local proxy" }));

    await waitFor(() =>
      expect(
        (screen.getByRole("textbox", { name: "Proxy host" }) as HTMLInputElement)
          .value,
      ).toBe("127.0.0.1"),
    );
    expect(
      (screen.getByRole("textbox", { name: "Port" }) as HTMLInputElement).value,
    ).toBe("7890");
    await waitFor(() =>
      expect(showToastMock).toHaveBeenCalledWith(
        "Local proxy detected at http://127.0.0.1:7890, filled in for you",
        "success",
      ),
    );
  });

  it("shows a not-found toast and keeps the manual fields untouched", async () => {
    const user = userEvent.setup();
    (window.api as unknown as { settings: Record<string, unknown> }).settings =
      {
        set: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue({}),
        detectLocalProxy: vi.fn().mockResolvedValue({ proxyUrl: null }),
      };
    useSettingsStore.getState().setNetworkProxy({
      mode: "manual",
      host: "192.168.1.2",
      port: 8118,
    });

    await renderWithI18n(<NetworkSettings />, { language: "en" });

    await user.click(screen.getByRole("button", { name: "Detect local proxy" }));

    await waitFor(() =>
      expect(showToastMock).toHaveBeenCalledWith(
        "No local proxy detected on common ports",
        "info",
      ),
    );
    expect(
      (screen.getByRole("textbox", { name: "Proxy host" }) as HTMLInputElement)
        .value,
    ).toBe("192.168.1.2");
    expect(
      (screen.getByRole("textbox", { name: "Port" }) as HTMLInputElement).value,
    ).toBe("8118");
  });
});
