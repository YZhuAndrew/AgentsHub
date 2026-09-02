import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LocaleMessages } from "../../../src/renderer/i18n";

function setNavigatorLanguage(language: string) {
  Object.defineProperty(window.navigator, "language", {
    configurable: true,
    value: language,
  });
}

describe("i18n initialization", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unmock("../../../src/renderer/i18n/locales/de.json");
  });

  it("prefers persisted language over system language", async () => {
    setNavigatorLanguage("fr-FR");
    localStorage.setItem(
      "prompthub-settings",
      JSON.stringify({ state: { language: "de" } }),
    );

    const module = await import("../../../src/renderer/i18n");
    await module.i18nReady;

    expect(module.default.language).toBe("de");
  });

  it("maps system language prefixes when no persisted language exists", async () => {
    setNavigatorLanguage("zh-Hant");

    const module = await import("../../../src/renderer/i18n");
    await module.i18nReady;

    expect(module.default.language).toBe("zh-TW");
  });

  it("loads non-initial locale resources before switching language", async () => {
    setNavigatorLanguage("en-US");

    const module = await import("../../../src/renderer/i18n");
    await module.i18nReady;

    expect(module.default.language).toBe("en");
    expect(module.default.hasResourceBundle("fr", "translation")).toBe(false);

    await module.changeLanguage("fr-FR");

    expect(module.default.language).toBe("fr");
    expect(module.default.hasResourceBundle("fr", "translation")).toBe(true);
  });

  it("falls back to English when the initial non-English locale fails to load", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    setNavigatorLanguage("en-US");
    localStorage.setItem(
      "prompthub-settings",
      JSON.stringify({ state: { language: "de" } }),
    );
    vi.doMock("../../../src/renderer/i18n/locales/de.json", () => {
      throw new Error("locale unavailable");
    });

    const module = await import("../../../src/renderer/i18n");
    await module.i18nReady;

    expect(module.default.language).toBe("en");
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy.mock.calls[0]?.[0]).toBe(
      "Failed to load initial language resources:",
    );
    expect(consoleErrorSpy.mock.calls[0]?.[1]).toBeInstanceOf(Error);
  });

  it("starts the target-locale load before the English bundle finishes", async () => {
    const module = await import("../../../src/renderer/i18n");
    let signalTargetStarted: () => void = () => undefined;
    const targetStarted = new Promise<void>((resolve) => {
      signalTargetStarted = resolve;
    });
    const loadCalls: string[] = [];
    // Empty objects stand in for the locale message trees; only ordering is
    // under test here, so the JSON shape is irrelevant.
    const english = {} as LocaleMessages;
    const french = {} as LocaleMessages;

    const resources = await module.resolveInitialResources(
      "fr",
      async (lang) => {
        loadCalls.push(lang);
        if (lang === "fr") {
          signalTargetStarted();
          return french;
        }
        // A serial implementation resolves English before starting the
        // target load, so this await would never complete.
        await targetStarted;
        return english;
      },
    );

    expect(resources.language).toBe("fr");
    expect(loadCalls.sort()).toEqual(["en", "fr"]);
    expect(resources.resources.en?.translation).toBe(english);
    expect(resources.resources.fr?.translation).toBe(french);
  });

  it("loads only English when the initial language is English", async () => {
    const module = await import("../../../src/renderer/i18n");
    const loadCalls: string[] = [];
    const english = {} as LocaleMessages;

    const resources = await module.resolveInitialResources(
      "en",
      async (lang) => {
        loadCalls.push(lang);
        return english;
      },
    );

    expect(resources.language).toBe("en");
    expect(loadCalls).toEqual(["en"]);
    expect(resources.resources.fr).toBeUndefined();
  });

  it("falls back to English resources when the target load rejects", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const module = await import("../../../src/renderer/i18n");
    const english = {} as LocaleMessages;

    const resources = await module.resolveInitialResources(
      "de",
      async (lang) => {
        if (lang === "de") throw new Error("locale unavailable");
        return english;
      },
    );

    expect(resources.language).toBe("en");
    expect(resources.resources.en?.translation).toBe(english);
    expect(resources.resources.de).toBeUndefined();
    expect(consoleErrorSpy.mock.calls[0]?.[0]).toBe(
      "Failed to load initial language resources:",
    );
  });
});
