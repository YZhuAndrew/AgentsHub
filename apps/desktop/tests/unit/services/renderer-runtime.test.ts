import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getRuntimeCapabilities,
  isAgentsHubCloudEnabled,
} from "../../../src/renderer/runtime";
import { normalizeSkillStoreSourceIdForRuntime } from "../../../src/renderer/services/cloud-store";

describe("renderer runtime capabilities", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete (window as Window & { __PROMPTHUB_WEB__?: boolean })
      .__PROMPTHUB_WEB__;
  });

  it("keeps AgentsHub Cloud disabled unless the build explicitly enables it", () => {
    vi.stubEnv("VITE_PROMPTHUB_CLOUD_ENABLED", "false");

    expect(isAgentsHubCloudEnabled()).toBe(false);
    expect(getRuntimeCapabilities().promptHubCloud).toBe(false);
    expect(normalizeSkillStoreSourceIdForRuntime("prompthub-cloud")).toBe(
      "official",
    );
    expect(normalizeSkillStoreSourceIdForRuntime("claude-code")).toBe(
      "claude-code",
    );
  });

  it("enables AgentsHub Cloud only for an explicitly enabled desktop build", () => {
    vi.stubEnv("VITE_PROMPTHUB_CLOUD_ENABLED", "true");

    expect(isAgentsHubCloudEnabled()).toBe(true);
    expect(getRuntimeCapabilities().promptHubCloud).toBe(true);
    expect(normalizeSkillStoreSourceIdForRuntime("prompthub-cloud")).toBe(
      "prompthub-cloud",
    );
  });

  it("normalizes the legacy in-store my-github selection to the official store", () => {
    expect(normalizeSkillStoreSourceIdForRuntime("my-github")).toBe("official");
    expect(normalizeSkillStoreSourceIdForRuntime("claude-code")).toBe(
      "claude-code",
    );
  });

  it("never exposes AgentsHub Cloud through the self-hosted web runtime", () => {
    vi.stubEnv("VITE_PROMPTHUB_CLOUD_ENABLED", "true");
    (
      window as Window & {
        __PROMPTHUB_WEB__?: boolean;
      }
    ).__PROMPTHUB_WEB__ = true;

    expect(isAgentsHubCloudEnabled()).toBe(false);
    expect(getRuntimeCapabilities().promptHubCloud).toBe(false);
  });
});
