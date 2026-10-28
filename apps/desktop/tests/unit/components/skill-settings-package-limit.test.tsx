import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach, vi } from "vitest";

import {
  SkillPackageSizeLimitSettings,
  SkillSettings,
} from "../../../src/renderer/components/settings/SkillSettings";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { renderWithI18n } from "../../helpers/i18n";

vi.mock("../../../src/renderer/components/ui/Toast", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("../../../src/renderer/components/ui/Toast")
  >();
  return {
    ...actual,
    useToast: () => ({ showToast: vi.fn() }),
  };
});

describe("SkillPackageSizeLimitSettings", () => {
  beforeEach(() => {
    (window.api as unknown as { settings: Record<string, unknown> }).settings =
      {
        set: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue({}),
      };
    localStorage.clear();
    useSettingsStore.setState({ skillPackageMaxFileMb: 64 });
  });

  it("renders the section with the default 64 MB value", async () => {
    await renderWithI18n(<SkillPackageSizeLimitSettings />, { language: "en" });

    expect(
      screen.getByRole("heading", { name: "Skill Package File Size Limit" }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Maximum single-file size (MB)"),
    ).toHaveValue("64");
  });

  it("commits a new limit on Enter and syncs it to main", async () => {
    const user = userEvent.setup();
    const setSpy = window.api.settings.set as ReturnType<typeof vi.fn>;
    await renderWithI18n(<SkillPackageSizeLimitSettings />, { language: "en" });

    const input = screen.getByLabelText("Maximum single-file size (MB)");
    await user.clear(input);
    await user.type(input, "128");
    await user.keyboard("{Enter}");

    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(128);
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({ skillPackageMaxFileMb: 128 }),
    );
    expect(input).toHaveValue("128");
  });

  it("clamps out-of-range values on blur", async () => {
    const user = userEvent.setup();
    await renderWithI18n(<SkillPackageSizeLimitSettings />, { language: "en" });

    const input = screen.getByLabelText("Maximum single-file size (MB)");
    await user.clear(input);
    await user.type(input, "0");
    await user.tab();

    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(1);
    expect(input).toHaveValue("1");
  });

  it("reverts to the current value when the input is cleared", async () => {
    const user = userEvent.setup();
    const setSpy = window.api.settings.set as ReturnType<typeof vi.fn>;
    await renderWithI18n(<SkillPackageSizeLimitSettings />, { language: "en" });

    const input = screen.getByLabelText("Maximum single-file size (MB)");
    await user.clear(input);
    await user.tab();

    expect(useSettingsStore.getState().skillPackageMaxFileMb).toBe(64);
    expect(
      setSpy.mock.calls.some(
        (call) => "skillPackageMaxFileMb" in (call[0] as object),
      ),
    ).toBe(false);
    expect(input).toHaveValue("64");
  });

  it("renders inside the full Skill settings page", async () => {
    await renderWithI18n(<SkillSettings />, { language: "en" });

    expect(
      screen.getByRole("heading", { name: "Skill Package File Size Limit" }),
    ).toBeInTheDocument();
  });
});
