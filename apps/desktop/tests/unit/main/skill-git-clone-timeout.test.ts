/**
 * @vitest-environment node
 *
 * Progress-aware git clone timeout guard and GitHub DNS anomaly hint.
 *
 * Field defect (2026-08-11/12, local device DB `skills.source_last_error`):
 * `git clone` of GitHub skill repositories was killed by a fixed 60s timeout
 * while actively transferring on slow/redirected networks. These tests pin
 * the replacement contract: clones die on 60s of silence (not wall clock),
 * a 10-minute overall cap bounds runaways, and GitHub DNS redirection is
 * reported in the failure diagnostic.
 */
import * as childProcess from "child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("child_process", async () => {
  const actual =
    await vi.importActual<typeof import("child_process")>("child_process");
  return {
    ...actual,
    spawn: vi.fn(actual.spawn),
  };
});

vi.mock("../../../src/main/database", () => ({
  initDatabase: vi.fn(),
}));

const dnsHintMock = vi.hoisted(() => vi.fn());

vi.mock("../../../src/main/services/skill-installer-remote", () => ({
  isPrivateAddress: () => false,
  resolvePublicAddress: vi.fn(async () => ({
    address: "203.0.113.10",
    family: 4,
  })),
  resolveGithubCloneDnsHint: dnsHintMock,
}));

import {
  createCloneTimeoutGuard,
  GIT_CLONE_INACTIVITY_TIMEOUT_MS,
  GIT_CLONE_OVERALL_TIMEOUT_MS,
  gitClone,
} from "../../../src/main/services/skill-installer-utils";

interface FakeCloneProcess {
  stderrHandlers: Map<string, (chunk: unknown) => void>;
  closeHandlers: Array<(code: number | null) => void>;
  errorHandlers: Array<(error: Error) => void>;
  kill: ReturnType<typeof vi.fn>;
}

function installFakeCloneProcess(): FakeCloneProcess {
  const stderrHandlers = new Map<string, (chunk: unknown) => void>();
  const closeHandlers: Array<(code: number | null) => void> = [];
  const errorHandlers: Array<(error: Error) => void> = [];
  const fake = {
    stdout: { on: vi.fn() },
    stderr: {
      on: vi.fn((event: string, cb: (chunk: unknown) => void) => {
        if (event === "data") stderrHandlers.set("data", cb);
      }),
    },
    on: vi.fn(
      (event: string, cb: ((code: number | null) => void) & ((error: Error) => void)) => {
        if (event === "close") closeHandlers.push(cb);
        if (event === "error") errorHandlers.push(cb);
      },
    ),
    kill: vi.fn(),
  };
  vi.mocked(childProcess.spawn).mockReturnValue(
    fake as unknown as childProcess.ChildProcess,
  );
  return { stderrHandlers, closeHandlers, errorHandlers, kill: fake.kill };
}

/** Flush the microtask chain between gitClone() and its spawn() call. */
async function flushCloneStart(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
}

function emitStderr(fake: FakeCloneProcess, chunk: string): void {
  fake.stderrHandlers.get("data")?.(Buffer.from(chunk));
}

describe("createCloneTimeoutGuard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps running while activity keeps resetting the inactivity deadline", () => {
    const onInactivity = vi.fn();
    const onOverall = vi.fn();
    const guard = createCloneTimeoutGuard({
      inactivityMs: 60_000,
      overallMs: 600_000,
      onInactivity,
      onOverall,
    });

    // Nine minutes of activity signals, each inside the 60s window.
    for (let minute = 0; minute < 9; minute += 1) {
      vi.advanceTimersByTime(50_000);
      guard.markActivity();
    }
    vi.advanceTimersByTime(50_000);

    expect(onInactivity).not.toHaveBeenCalled();
    expect(onOverall).not.toHaveBeenCalled();
    guard.dispose();
  });

  it("fires inactivity exactly once after the silence window", () => {
    const onInactivity = vi.fn();
    const guard = createCloneTimeoutGuard({
      inactivityMs: 60_000,
      overallMs: 600_000,
      onInactivity,
      onOverall: vi.fn(),
    });

    vi.advanceTimersByTime(59_999);
    expect(onInactivity).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onInactivity).toHaveBeenCalledTimes(1);

    // Activity after the fire must not resurrect the guard.
    guard.markActivity();
    vi.advanceTimersByTime(120_000);
    expect(onInactivity).toHaveBeenCalledTimes(1);
  });

  it("fires the overall cap even while activity keeps resetting inactivity", () => {
    const onInactivity = vi.fn();
    const onOverall = vi.fn();
    const guard = createCloneTimeoutGuard({
      inactivityMs: 60_000,
      overallMs: 600_000,
      onInactivity,
      onOverall,
    });

    // Chatty but never-ending clone: activity every 50s past the 10min cap.
    for (let minute = 0; minute < 13; minute += 1) {
      vi.advanceTimersByTime(50_000);
      guard.markActivity();
    }

    expect(onOverall).toHaveBeenCalledTimes(1);
    expect(onInactivity).not.toHaveBeenCalled();
  });

  it("settles exactly once when both deadlines mature in the same tick", () => {
    const onInactivity = vi.fn();
    const onOverall = vi.fn();
    createCloneTimeoutGuard({
      inactivityMs: 60_000,
      overallMs: 60_000,
      onInactivity,
      onOverall,
    });

    // Both timers are due in the same loop iteration; whichever callback
    // runs second must hit the settled early-return instead of firing
    // a second deadline callback.
    vi.advanceTimersByTime(60_000);

    expect(onInactivity.mock.calls.length + onOverall.mock.calls.length).toBe(
      1,
    );
  });

  it("settles exactly once when both deadline callbacks were already queued", () => {
    const fireInOrder = (reverse: boolean) => {
      const callbacks: Array<() => void> = [];
      const timers = {
        setTimeout: (callback: () => void): unknown => {
          callbacks.push(callback);
          return callbacks.length;
        },
        clearTimeout: (): void => {
          // A no-op: both callbacks are already dequeued for this tick.
        },
      };
      const onInactivity = vi.fn();
      const onOverall = vi.fn();
      createCloneTimeoutGuard({
        inactivityMs: 60_000,
        overallMs: 60_000,
        onInactivity,
        onOverall,
        timers,
      });
      const ordered = reverse ? [...callbacks].reverse() : callbacks;
      for (const callback of ordered) callback();
      return { onInactivity, onOverall };
    };

    // Scheduled order: overall callback wins, inactivity early-returns.
    const scheduled = fireInOrder(false);
    expect(scheduled.onOverall).toHaveBeenCalledTimes(1);
    expect(scheduled.onInactivity).not.toHaveBeenCalled();

    // Reverse order: inactivity callback wins, overall early-returns.
    const reversed = fireInOrder(true);
    expect(reversed.onInactivity).toHaveBeenCalledTimes(1);
    expect(reversed.onOverall).not.toHaveBeenCalled();
  });

  it("dispose after a fire is a no-op", () => {
    const onInactivity = vi.fn();
    const onOverall = vi.fn();
    const guard = createCloneTimeoutGuard({
      inactivityMs: 60_000,
      overallMs: 600_000,
      onInactivity,
      onOverall,
    });

    vi.advanceTimersByTime(60_000);
    expect(onInactivity).toHaveBeenCalledTimes(1);
    guard.dispose();
    vi.advanceTimersByTime(600_000);

    expect(onInactivity).toHaveBeenCalledTimes(1);
    expect(onOverall).not.toHaveBeenCalled();
  });

  it("dispose cancels both timers", () => {
    const onInactivity = vi.fn();
    const onOverall = vi.fn();
    const guard = createCloneTimeoutGuard({
      inactivityMs: 60_000,
      overallMs: 600_000,
      onInactivity,
      onOverall,
    });

    guard.dispose();
    vi.advanceTimersByTime(600_000);

    expect(onInactivity).not.toHaveBeenCalled();
    expect(onOverall).not.toHaveBeenCalled();
  });
});

describe("gitClone adaptive timeout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(childProcess.spawn).mockReset();
    dnsHintMock.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes the replacement constants for the fixed timeout", () => {
    expect(GIT_CLONE_INACTIVITY_TIMEOUT_MS).toBe(60_000);
    expect(GIT_CLONE_OVERALL_TIMEOUT_MS).toBe(600_000);
  });

  it("completes a slow-but-active clone that exceeds the old 60s wall clock", async () => {
    const fake = installFakeCloneProcess();
    const onProgress = vi.fn();

    const promise = gitClone(
      "https://github.com/owner/large-skill-repo",
      "/tmp/dest",
      undefined,
      onProgress,
    );
    await flushCloneStart();
    expect(fake.kill).not.toHaveBeenCalled();

    // Three minutes of continuous progress at 30s intervals — triple the
    // old hard timeout. Under the fixed timeout this clone was killed.
    for (let i = 0; i < 6; i += 1) {
      vi.advanceTimersByTime(30_000);
      emitStderr(fake, "Receiving objects:  50% (500/1000)\r");
    }

    expect(fake.kill).not.toHaveBeenCalled();
    fake.closeHandlers[0]?.(0);
    await expect(promise).resolves.toBeUndefined();
    expect(onProgress).toHaveBeenCalledWith({ percent: 100 });
  });

  it("kills the clone after 60s of silence and reports the no-progress window", async () => {
    const fake = installFakeCloneProcess();

    const promise = gitClone("https://github.com/owner/stalled-repo", "/tmp/dest");
    const assertion = expect(promise).rejects.toThrow(
      /60s of no progress.*stalled-repo/,
    );
    await flushCloneStart();

    emitStderr(fake, "Receiving objects:  10% (100/1000)\r");
    vi.advanceTimersByTime(59_999);
    expect(fake.kill).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(fake.kill).toHaveBeenCalledWith("SIGKILL");
    await assertion;
  });

  it("kills the clone at the overall cap even while output continues", async () => {
    const fake = installFakeCloneProcess();

    const promise = gitClone("https://github.com/owner/runaway-repo", "/tmp/dest");
    const assertion = expect(promise).rejects.toThrow(
      /maximum duration of 600s.*runaway-repo/,
    );
    await flushCloneStart();

    // Keep git "active" the whole time; only the overall cap can stop it.
    for (let minute = 0; minute < 12; minute += 1) {
      vi.advanceTimersByTime(50_000);
      emitStderr(fake, "Receiving objects:  55% (550/1000)\r");
    }

    expect(fake.kill).toHaveBeenCalledWith("SIGKILL");
    await assertion;
  });

  it("appends the GitHub DNS anomaly hint to a timeout diagnostic", async () => {
    const fake = installFakeCloneProcess();
    dnsHintMock
      .mockReset()
      .mockResolvedValue(
        "github.com resolved to 172.182.252.133, outside GitHub's published ranges",
      );

    const promise = gitClone("https://github.com/owner/redirected", "/tmp/dest");
    const assertion = expect(promise).rejects.toThrow(
      /60s of no progress.*redirected.*172\.182\.252\.133/s,
    );
    await flushCloneStart();
    vi.advanceTimersByTime(60_000);

    await assertion;
    expect(dnsHintMock).toHaveBeenCalledWith(
      "https://github.com/owner/redirected",
    );
  });

  it("appends the GitHub DNS anomaly hint to a non-zero exit diagnostic", async () => {
    const fake = installFakeCloneProcess();
    dnsHintMock
      .mockReset()
      .mockResolvedValue("github.com resolved to 203.0.113.9 (redirected)");

    const promise = gitClone("https://github.com/owner/failing", "/tmp/dest");
    await flushCloneStart();
    fake.closeHandlers[0]?.(128);

    await expect(promise).rejects.toThrow(/code 128.*203\.0\.113\.9/s);
  });

  it("falls back to the plain diagnostic when the hint lookup itself fails", async () => {
    const fake = installFakeCloneProcess();
    dnsHintMock.mockReset().mockRejectedValue(new Error("lookup exploded"));

    const promise = gitClone("https://github.com/owner/failing", "/tmp/dest");
    await flushCloneStart();
    fake.closeHandlers[0]?.(1);

    await expect(promise).rejects.toThrow(
      /^Git clone failed with code 1: $/,
    );
  });

  it("rejects with the sanitized spawn error", async () => {
    const fake = installFakeCloneProcess();

    const promise = gitClone("https://github.com/owner/spawn-error", "/tmp/dest");
    await flushCloneStart();
    fake.errorHandlers[0]?.(new Error("spawn git ENOENT"));

    await expect(promise).rejects.toThrow(
      /Git clone error: spawn git ENOENT/,
    );
  });

  it("leaves clone failures untouched when no hint resolves", async () => {
    const fake = installFakeCloneProcess();
    dnsHintMock.mockReset().mockResolvedValue(null);

    const promise = gitClone("https://gitea.example.com/team/skills", "/tmp/dest");
    await flushCloneStart();
    fake.closeHandlers[0]?.(1);

    await expect(promise).rejects.toThrow(
      /^Git clone failed with code 1: $/,
    );
  });
});
