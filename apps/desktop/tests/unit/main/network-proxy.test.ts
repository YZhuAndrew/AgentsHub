import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { IncomingMessage, RequestOptions } from "http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { Readable } from "stream";

const setProxyMock = vi.fn().mockResolvedValue(undefined);
const resolveProxyMock = vi.fn().mockResolvedValue("DIRECT");

vi.mock("electron", () => ({
  session: {
    defaultSession: {
      setProxy: setProxyMock,
      resolveProxy: resolveProxyMock,
    },
  },
}));

describe("network proxy service", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    setProxyMock.mockClear();
    resolveProxyMock.mockClear();
    resolveProxyMock.mockResolvedValue("DIRECT");
    process.env = { ...originalEnv };
  });

  afterEach(async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "system" });
    process.env = { ...originalEnv };
  });

  it("applies manual proxy to Electron session, proxy env, and request agents", async () => {
    const mod = await import("../../../src/main/services/network-proxy");

    await mod.applyNetworkProxySettings({
      mode: "manual",
      protocol: "http",
      host: "127.0.0.1",
      port: 7890,
      username: "u",
      password: "p",
      bypass: "<local>,localhost",
    });

    expect(setProxyMock).toHaveBeenLastCalledWith({
      mode: "fixed_servers",
      proxyRules: "http://u:p@127.0.0.1:7890",
      proxyBypassRules: "<local>,localhost",
    });
    expect(process.env.HTTP_PROXY).toBe("http://u:p@127.0.0.1:7890");
    expect(process.env.HTTPS_PROXY).toBe("http://u:p@127.0.0.1:7890");
    expect(
      mod.getHttpRequestAgent("https://api.github.com/repos"),
    ).toBeDefined();
    expect(mod.getHttpRequestAgent("https://localhost/test")).toBeUndefined();
  });

  it("routes SOCKS5 fetch requests through a proxied Node request agent", async () => {
    const originalFetch = globalThis.fetch;
    const fallbackFetch = vi.fn();
    const writeMock = vi.fn();
    const endMock = vi.fn();
    const requestMock = vi.fn(
      (
        _url: URL,
        options: RequestOptions,
        callback: (response: IncomingMessage) => void,
      ) => {
        const response = new Readable({
          read() {
            this.push("ok");
            this.push(null);
          },
        }) as Readable & {
          statusCode?: number;
          statusMessage?: string;
          headers: Record<string, string>;
        };
        response.statusCode = 200;
        response.statusMessage = "OK";
        response.headers = {};
        queueMicrotask(() => callback(response as unknown as IncomingMessage));
        return {
          on: vi.fn(),
          write: writeMock,
          end: endMock,
          destroy: vi.fn(),
        };
      },
    );

    globalThis.fetch = fallbackFetch as unknown as typeof fetch;
    vi.doMock("https", () => ({
      default: { request: requestMock },
      request: requestMock,
    }));

    try {
      const mod = await import("../../../src/main/services/network-proxy");

      await mod.applyNetworkProxySettings({
        mode: "manual",
        protocol: "socks5",
        host: "127.0.0.1",
        port: 7890,
        username: "",
        password: "",
        bypass: "<local>,localhost",
      });

      const response = await mod.fetchWithNetworkProxy(
        "https://example.com/api",
        {
          method: "POST",
          body: "payload",
        },
      );

      expect(await response.text()).toBe("ok");
      expect(fallbackFetch).not.toHaveBeenCalled();
      expect(requestMock).toHaveBeenCalled();
      expect(requestMock.mock.calls[0][1].agent).toBeDefined();
      expect(writeMock).toHaveBeenCalledWith("payload");
      expect(endMock).toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
      vi.doUnmock("https");
    }
  });

  it("clears inherited proxy environment in direct mode", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    process.env.HTTP_PROXY = "http://old.proxy:8080";
    process.env.HTTPS_PROXY = "http://old.proxy:8080";
    process.env.ALL_PROXY = "http://old.proxy:8080";
    process.env.http_proxy = "http://old.proxy:8080";

    await mod.applyNetworkProxySettings({ mode: "direct" });

    expect(setProxyMock).toHaveBeenLastCalledWith({ mode: "direct" });
    expect(process.env.HTTP_PROXY).toBeUndefined();
    expect(process.env.HTTPS_PROXY).toBeUndefined();
    expect(process.env.ALL_PROXY).toBeUndefined();
    expect(process.env.http_proxy).toBeUndefined();
  });

  it("restores the inherited proxy environment in system mode", async () => {
    process.env.HTTP_PROXY = "http://system.proxy:8080";
    process.env.HTTPS_PROXY = "http://system.proxy:8080";
    const mod = await import("../../../src/main/services/network-proxy");

    await mod.applyNetworkProxySettings({
      mode: "manual",
      protocol: "http",
      host: "127.0.0.1",
      port: 7890,
    });
    await mod.applyNetworkProxySettings({ mode: "system" });

    expect(setProxyMock).toHaveBeenLastCalledWith({ mode: "system" });
    expect(process.env.HTTP_PROXY).toBe("http://system.proxy:8080");
    expect(process.env.HTTPS_PROXY).toBe("http://system.proxy:8080");
  });
});

describe("git spawn proxy env", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    resolveProxyMock.mockClear();
    resolveProxyMock.mockResolvedValue("DIRECT");
    process.env = { ...originalEnv };
  });

  afterEach(async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "system" });
    process.env = { ...originalEnv };
  });

  it("returns explicit proxy variables in manual mode", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({
      mode: "manual",
      protocol: "http",
      host: "127.0.0.1",
      port: 7890,
      username: "",
      password: "",
      bypass: "localhost,<local>",
    });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(env.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
    expect(env.HTTP_PROXY).toBe("http://127.0.0.1:7890");
    expect(env.ALL_PROXY).toBe("http://127.0.0.1:7890");
    expect(env.https_proxy).toBe("http://127.0.0.1:7890");
    expect(env.NO_PROXY).toBe("localhost,<local>");
    expect(env.no_proxy).toBe("localhost,<local>");
  });

  it("adds no proxy variables for bypassed targets in manual mode", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({
      mode: "manual",
      protocol: "http",
      host: "127.0.0.1",
      port: 7890,
      bypass: "localhost",
    });

    const env = await mod.buildGitSpawnEnv("https://localhost/some/repo");
    expect(env.HTTPS_PROXY).toBeUndefined();
    expect(env.https_proxy).toBeUndefined();
  });

  it("adds nothing in direct mode", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "direct" });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(env).toEqual({});
  });

  it("adds nothing when manual proxy has no host", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({
      mode: "manual",
      protocol: "http",
      host: "",
      port: 0,
    });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(env).toEqual({});
  });

  it("resolves the system session proxy in system mode", async () => {
    resolveProxyMock.mockResolvedValue("PROXY 127.0.0.1:7890");
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "system" });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(resolveProxyMock).toHaveBeenCalledWith("https://github.com/owner/repo");
    expect(env.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
    expect(env.https_proxy).toBe("http://127.0.0.1:7890");
  });

  it("maps a SOCKS5 session proxy to a socks5 URL", async () => {
    resolveProxyMock.mockResolvedValue("SOCKS5 10.0.0.2:1080");
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "system" });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(env.HTTPS_PROXY).toBe("socks5://10.0.0.2:1080");
  });

  it("returns nothing when the session resolves DIRECT in system mode", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "system" });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(env).toEqual({});
  });

  it("propagates session resolution failures as an empty env", async () => {
    resolveProxyMock.mockRejectedValue(new Error("session unavailable"));
    const mod = await import("../../../src/main/services/network-proxy");
    await mod.applyNetworkProxySettings({ mode: "system" });

    const env = await mod.buildGitSpawnEnv("https://github.com/owner/repo");
    expect(env).toEqual({});
  });
});

describe("parseResolveProxyString", () => {
  it("parses the PAC-style proxy response forms", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    expect(mod.parseResolveProxyString("PROXY 127.0.0.1:7890")).toBe(
      "http://127.0.0.1:7890",
    );
    expect(mod.parseResolveProxyString("HTTPS PROXY proxy.example:8443")).toBe(
      "http://proxy.example:8443",
    );
    expect(mod.parseResolveProxyString("SOCKS5 10.0.0.2:1080")).toBe(
      "socks5://10.0.0.2:1080",
    );
    expect(mod.parseResolveProxyString("SOCKS 10.0.0.2:1080")).toBe(
      "socks5://10.0.0.2:1080",
    );
    expect(mod.parseResolveProxyString("DIRECT")).toBeNull();
    expect(mod.parseResolveProxyString("")).toBeNull();
    expect(mod.parseResolveProxyString("garbage here yes")).toBeNull();
  });
});

describe("detectLocalProxy", () => {
  it("returns the first reachable endpoint in candidate order", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    const servers = await Promise.all(
      [0, 0].map(
        () =>
          new Promise<net.Server>((resolve) => {
            const server = net.createServer();
            server.listen(0, "127.0.0.1", () => resolve(server));
          }),
      ),
    );
    const ports = servers.map(
      (server) => (server.address() as AddressInfo).port,
    );
    try {
      // Second listener's port is probed first; candidate order decides.
      const url = await mod.detectLocalProxy([ports[1], ports[0]]);
      expect(url).toBe(`http://127.0.0.1:${ports[1]}`);
    } finally {
      for (const server of servers) server.close();
    }
  });

  it("returns null when no candidate accepts a connection", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    const url = await mod.detectLocalProxy([1, 2, 3]);
    expect(url).toBeNull();
  });

  it("returns null for a non-routable endpoint after the probe timeout", async () => {
    const mod = await import("../../../src/main/services/network-proxy");
    const url = await mod.detectLocalProxy([9999], {
      host: "10.255.255.1",
      timeoutMs: 200,
    });
    expect(url).toBeNull();
  }, 5000);
});
