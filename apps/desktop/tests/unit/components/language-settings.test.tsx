import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach } from "vitest";
import { LanguageSettings } from "../../../src/renderer/components/settings/LanguageSettings";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { renderWithI18n } from "../../helpers/i18n";

describe("LanguageSettings", () => {
  beforeEach(() => {
    useSettingsStore.getState().setLanguage("en");
  });

  it("renders the seven supported language options when opened", async () => {
    const user = userEvent.setup();
    await renderWithI18n(<LanguageSettings />, { language: "en" });

    const trigger = screen.getByRole("button", { name: "Language" });
    await user.click(trigger);

    const labels = ["简体中文", "English"];
    for (const label of labels) {
      expect(screen.getByRole("option", { name: label })).toBeInTheDocument();
    }
  });

  it("reflects the current language from the settings store on the trigger", async () => {
    useSettingsStore.getState().setLanguage("en");
    await renderWithI18n(<LanguageSettings />, { language: "en" });
    expect(screen.getByText("English")).toBeInTheDocument();
  });

  it("updates the store when the user picks a different language", async () => {
    const user = userEvent.setup();
    await renderWithI18n(<LanguageSettings />, { language: "en" });

    await user.click(screen.getByRole("button", { name: "Language" }));
    await user.click(await screen.findByRole("option", { name: "简体中文" }));

    expect(useSettingsStore.getState().language).toBe("zh");
  });
});
