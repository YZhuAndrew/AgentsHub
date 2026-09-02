import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  generateSourceUpdateRequestId,
  useSourceUpdateProgress,
} from "../../../src/renderer/components/skill/useSourceUpdateProgress";
import type { SkillImportProgressDetail } from "@agentshub/shared/types";
import { installWindowMocks } from "../../helpers/window";

function installProgressMocks() {
  let progressListener:
    | ((progress: SkillImportProgressDetail) => void)
    | undefined;
  installWindowMocks({
    api: {
      skill: {
        onPackageOperationProgress: vi.fn((listener) => {
          progressListener = listener;
          return () => {
            progressListener = undefined;
          };
        }),
      },
    },
  });
  return {
    emit: (progress: SkillImportProgressDetail) =>
      act(() => progressListener?.(progress)),
  };
}

function detail(
  overrides: Partial<SkillImportProgressDetail>,
): SkillImportProgressDetail {
  return {
    kind: "scan",
    phase: "staging",
    message: "cloning-repository",
    requestId: "req-current",
    ...overrides,
  };
}

describe("useSourceUpdateProgress", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows progress only for the active request id", async () => {
    const { emit } = installProgressMocks();
    const { result } = renderHook(() => useSourceUpdateProgress());

    emit(detail({ requestId: "req-other", clonePercent: 11 }));
    await waitFor(() => expect(result.current.progress).toBeNull());

    act(() => result.current.beginRequest("req-current"));
    emit(detail({ requestId: "req-current", clonePercent: 42 }));
    await waitFor(() =>
      expect(result.current.progress?.clonePercent).toBe(42),
    );

    act(() => result.current.endRequest());
    expect(result.current.progress).toBeNull();
  });

  it("drops the previous request progress when a new request begins", async () => {
    const { emit } = installProgressMocks();
    const { result } = renderHook(() => useSourceUpdateProgress());

    act(() => result.current.beginRequest("req-a"));
    emit(detail({ requestId: "req-a", message: "cloning-repository" }));
    await waitFor(() => expect(result.current.progress).not.toBeNull());

    act(() => result.current.beginRequest("req-b"));
    expect(result.current.progress).toBeNull();

    emit(detail({ requestId: "req-a", message: "reading-files" }));
    expect(result.current.progress).toBeNull();

    emit(detail({ requestId: "req-b", message: "reading-files" }));
    await waitFor(() =>
      expect(result.current.progress?.message).toBe("reading-files"),
    );
  });

  it("generates unique correlation ids", () => {
    const first = generateSourceUpdateRequestId();
    const second = generateSourceUpdateRequestId();
    expect(first).not.toBe(second);
    expect(first).toMatch(/^skill-/);
  });
});
