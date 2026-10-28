/**
 * @vitest-environment node
 *
 * FR-001/FR-002 (skill-private-github-repo-import): Git clones of
 * https://github.com repositories must authenticate with the configured
 * GitHub personal access token — delivered via GIT_ASKPASS and process
 * environment only, never in argv, URLs, .git/config, or diagnostics —
 * while every other path stays byte-for-byte unchanged.
 */
import * as childProcess from "child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

vi.mock("../../../src/main/settings/settings-readers", () => ({
  readGithubTokenSetting: vi.fn(),
}));

const buildGitSpawnEnvMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({}),
);
const detectLocalProxyMock = vi.hoisted(() => vi.fn());

vi.mock("../../../src/main/services/network-proxy", () => ({
  buildGitSpawnEnv: buildGitSpawnEnvMock,
  detectLocalProxy: detectLocalProxyMock,
  getActiveNetworkProxySettings: vi.fn(() => ({ mode: "system" })),
}));

import { initDatabase } from "../../../src/main/database";
import { readGithubTokenSetting } from "../../../src/main/settings/settings-readers";
import {
  gitClone,
  gitListRemoteBranches,
} from "../../../src/main/services/skill-installer-utils";

const TOKEN = "ghp_testtoken1234567890";

interface SpawnCapture {
  args: string[];
  env: NodeJS.ProcessEnv;
  closeHandlers: Array<(code: number | null) => void>;
  stderrHandlers: Map<string, (chunk: unknown) => void>;
}

function captureSpawn(): SpawnCapture {
  const capture: SpawnCapture = {
    args: [],
    env: {},
    closeHandlers: [],
    stderrHandlers: new Map(),
  };
  vi.mocked(childProcess.spawn).mockImplementation(
    (((command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
      capture.args = [command, ...args];
      capture.env = options?.env ?? {};
      return {
        stdout: { on: vi.fn() },
        stderr: {
          on: vi.fn((event: string, cb: (chunk: unknown) => void) => {
            if (event === "data") capture.stderrHandlers.set("data", cb);
          }),
        },
        on: vi.fn((event: string, cb: (code: number | null) => void) => {
          if (event === "close") capture.closeHandlers.push(cb);
        }),
        kill: vi.fn(),
      } as unknown as childProcess.ChildProcess;
    }) as unknown as typeof childProcess.spawn),
  );
  return capture;
}

function listAskpassDirs(): string[] {
  return fs
    .readdirSync(os.tmpdir())
    .filter((name) => name.startsWith("prompthub-git-auth-"))
    .map((name) => path.join(os.tmpdir(), name));
}

describe("authenticated GitHub clone", () => {
  beforeEach(() => {
    vi.mocked(childProcess.spawn).mockReset();
    dnsHintMock.mockReset().mockResolvedValue(null);
    for (const dir of listAskpassDirs()) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    for (const dir of listAskpassDirs()) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function setToken(token: string | null): void {
    vi.mocked(initDatabase).mockReturnValue({ prepare: () => undefined } as never);
    vi.mocked(readGithubTokenSetting).mockReturnValue(token);
  }

  async function flush(): Promise<void> {
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());
  }

  it("injects askpass credentials for github.com HTTPS clones when a token is configured", async () => {
    setToken(TOKEN);
    const capture = captureSpawn();

    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await flush();

    expect(capture.args[0]).toBe("git");
    expect(capture.args.slice(1, 4)).toEqual([
      "-c",
      "credential.helper=",
      "clone",
    ]);
    expect(JSON.stringify(capture.args)).not.toContain(TOKEN);

    expect(capture.env.GIT_ASKPASS).toBeTruthy();
    expect(capture.env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(capture.env.CLONE_GIT_USERNAME).toBe("x-access-token");
    expect(capture.env.CLONE_GIT_TOKEN).toBe(TOKEN);

    capture.closeHandlers[0]?.(0);
    await expect(promise).resolves.toBeUndefined();
  });

  it("keeps the askpass script secret-free, executable, and env-driven", async () => {
    setToken(TOKEN);
    const capture = captureSpawn();

    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await flush();

    const askpass = capture.env.GIT_ASKPASS as string;
    const stat = fs.statSync(askpass);
    expect(stat.mode & 0o111).not.toBe(0);
    const script = fs.readFileSync(askpass, "utf-8");
    expect(script).not.toContain(TOKEN);
    expect(script).toContain("CLONE_GIT_USERNAME");
    expect(script).toContain("CLONE_GIT_TOKEN");

    // The script answers credential prompts from its environment.
    const username = childProcess.execFileSync(
      "/bin/sh",
      [askpass, "Username for 'https://github.com':"],
      { env: { ...process.env, CLONE_GIT_USERNAME: "x-access-token", CLONE_GIT_TOKEN: TOKEN } },
    ).toString();
    expect(username.trim()).toBe("x-access-token");
    const password = childProcess.execFileSync(
      "/bin/sh",
      [askpass, "Password for 'https://x-access-token@github.com':"],
      { env: { ...process.env, CLONE_GIT_USERNAME: "x-access-token", CLONE_GIT_TOKEN: TOKEN } },
    ).toString();
    expect(password.trim()).toBe(TOKEN);

    capture.closeHandlers[0]?.(0);
    await expect(promise).resolves.toBeUndefined();
  });

  it("removes the askpass artifacts after a failed clone", async () => {
    setToken(TOKEN);
    const capture = captureSpawn();

    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    const assertion = expect(promise).rejects.toThrow(/code 128/);
    await flush();

    const askpass = capture.env.GIT_ASKPASS as string;
    expect(fs.existsSync(askpass)).toBe(true);

    capture.closeHandlers[0]?.(128);
    await assertion;

    await vi.waitFor(() => expect(fs.existsSync(askpass)).toBe(false));
  });

  it("authenticates ls-remote for github.com with a configured token", async () => {
    setToken(TOKEN);
    const capture = captureSpawn();

    const promise = gitListRemoteBranches("https://github.com/owner/private-skill");
    await flush();

    expect(capture.args.slice(1, 4)).toEqual([
      "-c",
      "credential.helper=",
      "ls-remote",
    ]);
    expect(capture.env.GIT_ASKPASS).toBeTruthy();
    expect(capture.env.CLONE_GIT_TOKEN).toBe(TOKEN);

    capture.closeHandlers[0]?.(0);
    await expect(promise).resolves.toEqual([]);
  });
});

describe("unauthenticated paths unchanged", () => {
  beforeEach(() => {
    vi.mocked(childProcess.spawn).mockReset();
    dnsHintMock.mockReset().mockResolvedValue(null);
  });

  async function flush(): Promise<void> {
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());
  }

  function captureEnvAndArgs(): {
    env: NodeJS.ProcessEnv;
    args: string[];
    close: () => void;
  } {
    const state = {
      env: {} as NodeJS.ProcessEnv,
      args: [] as string[],
      closeHandlers: [] as Array<(code: number | null) => void>,
    };
    vi.mocked(childProcess.spawn).mockImplementation(
      (((command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
        state.args = args;
        state.env = options?.env ?? {};
        return {
          stdout: { on: vi.fn() },
          stderr: { on: vi.fn() },
          on: vi.fn((event: string, cb: (code: number | null) => void) => {
            if (event === "close") state.closeHandlers.push(cb);
          }),
          kill: vi.fn(),
        } as unknown as childProcess.ChildProcess;
      }) as unknown as typeof childProcess.spawn),
    );
    return {
      get env() {
        return state.env;
      },
      get args() {
        return state.args;
      },
      close: () => state.closeHandlers[0]?.(0),
    };
  }

  it("does not inject anything without a configured token", async () => {
    vi.mocked(initDatabase).mockReturnValue({ prepare: () => undefined } as never);
    vi.mocked(readGithubTokenSetting).mockReturnValue(null);
    const state = captureEnvAndArgs();

    const promise = gitClone("https://github.com/owner/public-skill", "/tmp/dest");
    const assertion = expect(promise).resolves.toBeUndefined();
    await flush();
    state.close();

    expect(state.args).toEqual([
      "clone",
      "--depth",
      "1",
      "--progress",
      "--",
      "https://github.com/owner/public-skill",
      "/tmp/dest",
    ]);
    expect(state.env.GIT_ASKPASS).toBeUndefined();
    expect(state.env.CLONE_GIT_TOKEN).toBeUndefined();
    await assertion;
  });

  it("does not inject credentials for non-GitHub hosts even with a token", async () => {
    vi.mocked(initDatabase).mockReturnValue({ prepare: () => undefined } as never);
    vi.mocked(readGithubTokenSetting).mockReturnValue(TOKEN);
    const state = captureEnvAndArgs();

    const promise = gitClone("https://gitea.example.com/team/skills", "/tmp/dest");
    const assertion = expect(promise).resolves.toBeUndefined();
    await flush();
    state.close();

    expect(state.args).toEqual([
      "clone",
      "--depth",
      "1",
      "--progress",
      "--",
      "https://gitea.example.com/team/skills",
      "/tmp/dest",
    ]);
    expect(state.env.GIT_ASKPASS).toBeUndefined();
    await assertion;
  });

  it("does not inject credentials for SSH-style GitHub URLs", async () => {
    vi.mocked(initDatabase).mockReturnValue({ prepare: () => undefined } as never);
    vi.mocked(readGithubTokenSetting).mockReturnValue(TOKEN);
    const state = captureEnvAndArgs();

    const promise = gitClone("git@github.com:owner/private-skill.git", "/tmp/dest");
    const assertion = expect(promise).resolves.toBeUndefined();
    await flush();
    state.close();

    expect(state.env.GIT_ASKPASS).toBeUndefined();
    expect(state.args).toEqual([
      "clone",
      "--depth",
      "1",
      "--progress",
      "--",
      "git@github.com:owner/private-skill.git",
      "/tmp/dest",
    ]);
    await assertion;
  });

  it("survives an unavailable settings database without injection", async () => {
    vi.mocked(initDatabase).mockImplementation(() => {
      throw new Error("db unavailable");
    });
    const state = captureEnvAndArgs();

    const promise = gitClone("https://github.com/owner/public-skill", "/tmp/dest");
    const assertion = expect(promise).resolves.toBeUndefined();
    await flush();
    state.close();

    expect(state.env.GIT_ASKPASS).toBeUndefined();
    await assertion;
  });
});

describe("git spawn proxy env passthrough", () => {
  beforeEach(() => {
    vi.mocked(childProcess.spawn).mockReset();
    dnsHintMock.mockReset().mockResolvedValue(null);
    vi.mocked(initDatabase).mockReturnValue({ prepare: () => undefined } as never);
    vi.mocked(readGithubTokenSetting).mockReturnValue(null);
    buildGitSpawnEnvMock.mockResolvedValue({
      HTTPS_PROXY: "http://127.0.0.1:7890",
      https_proxy: "http://127.0.0.1:7890",
    });
  });

  it("spawns git clone with the resolved proxy env merged over process.env", async () => {
    const capture = captureSpawn();
    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());

    expect(capture.env.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
    expect(capture.env.https_proxy).toBe("http://127.0.0.1:7890");
    expect(buildGitSpawnEnvMock).toHaveBeenCalledWith(
      "https://github.com/owner/private-skill",
    );
    // Settle the clone; capture only observes spawn options.
    capture.closeHandlers.forEach((handler) => handler(0));
    await promise;
  });

  it("lets authenticated clone auth env win over proxy env conflicts", async () => {
    vi.mocked(readGithubTokenSetting).mockReturnValue(TOKEN);
    buildGitSpawnEnvMock.mockResolvedValue({
      GIT_ASKPASS: "/should-not-win/askpass",
    });
    const capture = captureSpawn();
    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());

    expect(capture.env.GIT_ASKPASS).not.toBe("/should-not-win/askpass");
    expect(capture.env.GIT_ASKPASS).toContain("prompthub-git-auth-");
    capture.closeHandlers.forEach((handler) => handler(0));
    await promise;
  });
});

describe("git clone failure proxy hint", () => {
  beforeEach(() => {
    vi.mocked(childProcess.spawn).mockReset();
    dnsHintMock.mockReset().mockResolvedValue(null);
    vi.mocked(initDatabase).mockReturnValue({ prepare: () => undefined } as never);
    vi.mocked(readGithubTokenSetting).mockReturnValue(null);
    buildGitSpawnEnvMock.mockResolvedValue({});
    detectLocalProxyMock.mockReset();
    detectLocalProxyMock.mockResolvedValue(null);
  });

  function failCloneWithStderr(): Promise<void> {
    const capture = captureSpawn();
    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    return promise.then(
      () => {
        throw new Error("clone should have failed");
      },
      () => {
        expect(capture.args[1]).toBe("clone");
      },
    );
  }

  it("appends the detected local proxy to clone failure diagnostics", async () => {
    detectLocalProxyMock.mockResolvedValue("http://127.0.0.1:7890");
    const capture = captureSpawn();
    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());
    capture.stderrHandlers.get("data")?.("fatal: unable to access");
    capture.closeHandlers.forEach((handler) => handler(128));
    await expect(promise).rejects.toThrow(
      /local proxy detected at http:\/\/127\.0\.0\.1:7890/,
    );
  });

  it("keeps plain failure messages when no local proxy is detected", async () => {
    detectLocalProxyMock.mockResolvedValue(null);
    const capture = captureSpawn();
    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());
    capture.stderrHandlers.get("data")?.("fatal: unable to access");
    capture.closeHandlers.forEach((handler) => handler(128));
    await expect(promise).rejects.not.toThrow(/local proxy detected/);
  });

  it("skips the proxy hint when a manual proxy is already configured", async () => {
    // getActiveNetworkProxySettings is mocked to "system" at module level;
    // rewire it through the module for this assertion.
    const networkProxy = await import("../../../src/main/services/network-proxy");
    const original = vi.mocked(networkProxy.getActiveNetworkProxySettings);
    const spy = vi.spyOn(networkProxy, "getActiveNetworkProxySettings");
    void original;
    spy.mockReturnValue({ mode: "manual" } as never);
    detectLocalProxyMock.mockResolvedValue("http://127.0.0.1:7890");
    const capture = captureSpawn();
    const promise = gitClone("https://github.com/owner/private-skill", "/tmp/dest");
    await vi.waitFor(() => expect(childProcess.spawn).toHaveBeenCalled());
    capture.stderrHandlers.get("data")?.("fatal: unable to access");
    capture.closeHandlers.forEach((handler) => handler(128));
    await expect(promise).rejects.not.toThrow(/local proxy detected/);
    spy.mockRestore();
  });
});
