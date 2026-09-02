/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "events";

const httpRequestMock = vi.hoisted(() => vi.fn());
const getHttpRequestAgentMock = vi.hoisted(() => vi.fn());

vi.mock("http", async () => {
  const actual = await vi.importActual<typeof import("http")>("http");
  return {
    ...actual,
    request: httpRequestMock,
  };
});

vi.mock("https", async () => {
  const actual = await vi.importActual<typeof import("https")>("https");
  return {
    ...actual,
    request: httpRequestMock,
  };
});

vi.mock("dns/promises", () => ({
  lookup: vi.fn(),
}));

vi.mock("../../../src/main/services/network-proxy", () => ({
  getHttpRequestAgent: getHttpRequestAgentMock,
}));

import * as dns from "dns/promises";
import {
  fetchRemoteBytes,
  fetchRemoteText,
  getRemoteFetchMaxBytes,
  resolvePublicAddress,
} from "../../../src/main/services/skill-installer-remote";

const REMOTE_FETCH_MAX_BYTES = 10 * 1024 * 1024;

describe("skill-installer-remote", () => {
  beforeEach(() => {
    vi.mocked(dns.lookup).mockReset();
    httpRequestMock.mockReset();
    getHttpRequestAgentMock.mockReset().mockReturnValue(undefined);
  });

  it("allows the issue 165 GitHub tree payload under the global byte cap", () => {
    const issue165TreePayloadBytes = 6_329_653;
    const githubRecursiveTreeUrl = new URL(
      "https://api.github.com/repos/sickn33/antigravity-awesome-skills/git/trees/main?recursive=1",
    );

    expect(getRemoteFetchMaxBytes(githubRecursiveTreeUrl)).toBe(
      REMOTE_FETCH_MAX_BYTES,
    );
    expect(issue165TreePayloadBytes).toBeLessThanOrEqual(
      getRemoteFetchMaxBytes(githubRecursiveTreeUrl),
    );
  });

  it.each([
    "https://raw.githubusercontent.com/sickn33/antigravity-awesome-skills/main/README.md",
    "https://api.github.com/repos/sickn33/antigravity-awesome-skills",
    "https://api.github.com/repos/sickn33/antigravity-awesome-skills/git/trees/main",
    "https://api.github.com/repos/sickn33/antigravity-awesome-skills/git/trees/main?recursive=true",
    "https://example.com/repos/sickn33/antigravity-awesome-skills/git/trees/main?recursive=1",
  ])("uses the same global byte cap for remote content %s", (targetUrl) => {
    expect(getRemoteFetchMaxBytes(new URL(targetUrl))).toBe(
      REMOTE_FETCH_MAX_BYTES,
    );
  });

  it("allows trusted remote hosts when DNS is mapped to 198.18.x.x compatibility addresses", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "198.18.0.195", family: 4 },
    ]);

    await expect(
      resolvePublicAddress("raw.githubusercontent.com"),
    ).resolves.toEqual({ address: "198.18.0.195", family: 4 });
  });

  it("allows trusted remote hosts when DNS is mapped to translated IPv6 compatibility addresses", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "::ffff:0:c612:c3", family: 6 },
    ]);

    await expect(
      resolvePublicAddress("raw.githubusercontent.com"),
    ).resolves.toEqual({ address: "::ffff:0:c612:c3", family: 6 });
  });

  it("allows ClawHub as a trusted preconfigured store host", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "198.18.0.195", family: 4 },
    ]);

    await expect(resolvePublicAddress("clawhub.ai")).resolves.toEqual({
      address: "198.18.0.195",
      family: 4,
    });
  });

  it("allows the www ClawHub host used by redirects or canonical URLs", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "198.18.0.196", family: 4 },
    ]);

    await expect(resolvePublicAddress("www.clawhub.ai")).resolves.toEqual({
      address: "198.18.0.196",
      family: 4,
    });
  });

  it("still blocks untrusted hosts that resolve to 198.18.x.x", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "198.18.0.42", family: 4 },
    ]);

    await expect(resolvePublicAddress("example.com")).rejects.toThrow(
      /Access to internal network addresses is not allowed/,
    );
  });

  it("allows proxy compatibility DNS answers for arbitrary public hosts", async () => {
    const proxyAgent = { proxy: true };
    getHttpRequestAgentMock.mockReturnValue(proxyAgent);
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "198.18.0.42", family: 4 },
    ]);
    httpRequestMock.mockImplementationOnce((options, callback) => {
      const response = new EventEmitter() as EventEmitter & {
        headers: Record<string, string>;
        resume: () => void;
        statusCode: number;
      };
      response.statusCode = 200;
      response.headers = {};
      response.resume = vi.fn();
      const request = {
        destroy: vi.fn(),
        end: vi.fn(() => {
          callback(response);
          response.emit("data", Buffer.from("ok"));
          response.emit("end");
        }),
        on: vi.fn(),
      };
      return request;
    });

    await expect(
      fetchRemoteText("https://community.example/skill.md"),
    ).resolves.toBe("ok");
    expect(httpRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        hostname: "community.example",
        agent: proxyAgent,
        path: "/skill.md",
      }),
      expect.any(Function),
    );
    expect(httpRequestMock.mock.calls[0][0]).not.toHaveProperty("family");
  });

  it("still blocks real private addresses when a proxy is configured", async () => {
    getHttpRequestAgentMock.mockReturnValue({ proxy: true });
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "192.168.31.12", family: 4 },
    ]);

    await expect(
      fetchRemoteText("https://internal.example/skill.md"),
    ).rejects.toThrow(/Access to internal network addresses is not allowed/);
    expect(httpRequestMock).not.toHaveBeenCalled();
  });

  it("allows proxy compatibility DNS answers for remote package bytes", async () => {
    const proxyAgent = { proxy: true };
    getHttpRequestAgentMock.mockReturnValue(proxyAgent);
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "198.19.0.42", family: 4 },
    ]);
    httpRequestMock.mockImplementationOnce((options, callback) => {
      const response = new EventEmitter() as EventEmitter & {
        headers: Record<string, string>;
        resume: () => void;
        statusCode: number;
      };
      response.statusCode = 200;
      response.headers = {};
      response.resume = vi.fn();
      const request = {
        destroy: vi.fn(),
        end: vi.fn(() => {
          callback(response);
          response.emit("data", Buffer.from([1, 2, 3]));
          response.emit("end");
        }),
        on: vi.fn(),
      };
      return request;
    });

    await expect(
      fetchRemoteBytes("https://community.example/skill.zip"),
    ).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(httpRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        hostname: "community.example",
        agent: proxyAgent,
        path: "/skill.zip",
      }),
      expect.any(Function),
    );
  });

  it("blocks private network addresses by default", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "192.168.31.12", family: 4 },
    ]);

    await expect(resolvePublicAddress("gitea.company.test")).rejects.toThrow(
      /Access to internal network addresses is not allowed/,
    );
  });

  it("allows explicit private network access for user-selected Git hosts", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "192.168.31.12", family: 4 },
    ]);

    await expect(
      resolvePublicAddress("gitea.company.test", {
        allowPrivateNetwork: true,
      }),
    ).resolves.toEqual({ address: "192.168.31.12", family: 4 });
  });

  it("does not let the private network option bypass localhost hostnames", async () => {
    await expect(
      resolvePublicAddress("localhost", { allowPrivateNetwork: true }),
    ).rejects.toThrow(/Access to local network addresses is not allowed/);
  });

  it("rejects public HTTP even when private network access is enabled", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "93.184.216.34", family: 4 },
    ]);

    await expect(
      fetchRemoteText("http://example.com/team/skills", 0, {
        allowPrivateNetwork: true,
        allowInsecurePrivateNetworkHttp: true,
      }),
    ).rejects.toThrow(/Only HTTPS URLs are allowed/);
    expect(httpRequestMock).not.toHaveBeenCalled();
  });

  it("allows HTTP only for explicitly trusted private Git hosts", async () => {
    vi.mocked(dns.lookup).mockResolvedValueOnce([
      { address: "192.168.31.12", family: 4 },
    ]);
    httpRequestMock.mockImplementationOnce((options, callback) => {
      const response = new EventEmitter() as EventEmitter & {
        headers: Record<string, string>;
        resume: () => void;
        statusCode: number;
      };
      response.statusCode = 200;
      response.headers = {};
      response.resume = vi.fn();
      const request = {
        destroy: vi.fn(),
        end: vi.fn(() => {
          callback(response);
          response.emit("data", Buffer.from("ok"));
          response.emit("end");
        }),
        on: vi.fn(),
      };
      return request;
    });

    await expect(
      fetchRemoteText("http://gitea.company.test/api/v1/repos/team/skills", 0, {
        allowPrivateNetwork: true,
        allowInsecurePrivateNetworkHttp: true,
      }),
    ).resolves.toBe("ok");
    expect(httpRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        hostname: "192.168.31.12",
        method: "GET",
        path: "/api/v1/repos/team/skills",
        protocol: "http:",
      }),
      expect.any(Function),
    );
  });
});

/**
 * Issue #108 regression: the GitHub PAT from settings must be attached only
 * when the target host is an official GitHub endpoint. This prevents leaking
 * the token to any third party via redirects or user-controlled URLs.
 */
describe("shouldAttachGithubAuth (issue #108)", () => {
  // Imported lazily so the dns mock above does not leak into this block.
  async function load() {
    const mod =
      await import("../../../src/main/services/skill-installer-remote");
    return mod.shouldAttachGithubAuth;
  }

  it.each(["api.github.com", "raw.githubusercontent.com", "codeload.github.com"])(
    "attaches the token for trusted host %s",
    async (host) => {
      const shouldAttachGithubAuth = await load();
      expect(shouldAttachGithubAuth(host)).toBe(true);
    },
  );

  it.each([
    "api.github.com".toUpperCase(),
    "Api.GitHub.com",
    "RAW.githubusercontent.com",
  ])("is case-insensitive for trusted host %s", async (host) => {
    const shouldAttachGithubAuth = await load();
    expect(shouldAttachGithubAuth(host)).toBe(true);
  });

  it.each([
    "example.com",
    // codeload.github.com moved to the trusted list when the clone fallback
    // (skill-git-codeload-fallback) started fetching private-repo tarballs
    // with the user's PAT; it is GitHub-owned content infrastructure and
    // redirects away from the allowlist still drop the token.
    "github.com", // the git endpoint, NOT the API — no token here
    "evilgithub.com",
    "api.github.com.evil.com",
    "raw.githubusercontent.com.attacker.net",
    "skills.sh",
  ])("never attaches the token for untrusted host %s", async (host) => {
    const shouldAttachGithubAuth = await load();
    expect(shouldAttachGithubAuth(host)).toBe(false);
  });

  it("returns false for empty or garbage hostnames", async () => {
    const shouldAttachGithubAuth = await load();
    expect(shouldAttachGithubAuth("")).toBe(false);
    expect(shouldAttachGithubAuth("   ")).toBe(false);
    expect(shouldAttachGithubAuth("http://api.github.com")).toBe(false);
  });
});

/**
 * Skill Git clone resilience: detect when github.com resolves outside
 * GitHub's published Git service ranges (field case: 172.182.252.133 on a
 * redirected network caused persistent 60s clone timeouts).
 */
describe("GitHub clone DNS anomaly hint", () => {
  async function load() {
    const mod =
      await import("../../../src/main/services/skill-installer-remote");
    return {
      isOfficialGithubIpv4: mod.isOfficialGithubIpv4,
      resolveGithubCloneDnsHint: mod.resolveGithubCloneDnsHint,
      GITHUB_GIT_IPV4_RANGES: mod.GITHUB_GIT_IPV4_RANGES,
    };
  }

  beforeEach(() => {
    vi.mocked(dns.lookup).mockReset();
  });

  describe("isOfficialGithubIpv4", () => {
    it.each([
      // First and last usable address of every published range.
      ["140.82.112.0", true],
      ["140.82.127.255", true],
      ["140.82.121.4", true],
      ["143.55.192.0", true],
      ["143.55.207.255", true],
      ["185.199.108.0", true],
      ["185.199.111.255", true],
      ["192.30.252.0", true],
      ["192.30.255.255", true],
      ["20.201.28.144", true],
      ["20.201.28.159", true],
      ["4.160.170.0", true],
      ["4.160.171.255", true],
      // Regional /32 addresses published by api.github.com/meta (2026-09-01),
      // including the address observed during the 2026-09-01 incident.
      ["20.205.243.166", true],
      ["20.205.243.160", true],
      ["172.182.252.133", true],
      ["172.182.252.135", true],
      ["48.204.201.5", true],
      ["143.55.64.0", true],
      ["143.55.79.255", true],
      // Outside every range: redirected, private, adjacent, garbage.
      ["140.82.111.255", false],
      ["140.82.128.0", false],
      ["143.55.63.255", false],
      ["143.55.80.0", false],
      ["143.55.191.255", false],
      ["185.199.107.255", false],
      ["185.199.112.0", false],
      ["192.30.251.255", false],
      ["192.31.0.0", false],
      ["20.201.28.143", false],
      ["20.201.28.160", false],
      ["4.160.169.255", false],
      ["4.160.172.0", false],
      ["127.0.0.1", false],
      ["not-an-ip", false],
      ["abc.def.ghi.jkl", false],
      ["999.999.999.999", false],
      ["1.2.3", false],
      ["", false],
    ])("%s → %s", async (ip, expected) => {
      const { isOfficialGithubIpv4 } = await load();
      expect(isOfficialGithubIpv4(ip)).toBe(expected);
    });

    it("never classifies IPv6 as official (no false hints on IPv6 hosts)", async () => {
      const { isOfficialGithubIpv4 } = await load();
      expect(isOfficialGithubIpv4("2606:50c0:8000::153")).toBe(false);
      expect(isOfficialGithubIpv4("::1")).toBe(false);
    });
  });

  describe("resolveGithubCloneDnsHint", () => {
    it("returns null for non-github hosts without touching DNS", async () => {
      const { resolveGithubCloneDnsHint } = await load();
      expect(
        await resolveGithubCloneDnsHint("https://gitea.example.com/team/skills"),
      ).toBeNull();
      expect(dns.lookup).not.toHaveBeenCalled();
    });

    it("returns null for malformed URLs", async () => {
      const { resolveGithubCloneDnsHint } = await load();
      expect(await resolveGithubCloneDnsHint("not a url")).toBeNull();
      expect(dns.lookup).not.toHaveBeenCalled();
    });

    it("returns null when github.com resolves to an official range", async () => {
      vi.mocked(dns.lookup).mockResolvedValue([
        { address: "140.82.121.4", family: 4 },
      ] as Awaited<ReturnType<typeof dns.lookup>>);
      const { resolveGithubCloneDnsHint } = await load();

      expect(
        await resolveGithubCloneDnsHint("https://github.com/owner/repo"),
      ).toBeNull();
    });

    it("names the redirected address and suggests a git proxy", async () => {
      vi.mocked(dns.lookup).mockResolvedValue([
        { address: "203.0.113.77", family: 4 },
      ] as Awaited<ReturnType<typeof dns.lookup>>);
      const { resolveGithubCloneDnsHint } = await load();

      const hint = await resolveGithubCloneDnsHint(
        "https://github.com/owner/repo.git",
      );
      expect(hint).toContain("203.0.113.77");
      expect(hint).toContain("github.com");
      expect(hint!.toLowerCase()).toContain("proxy");
    });

    it("returns null for IPv6 answers (cannot judge parity)", async () => {
      vi.mocked(dns.lookup).mockResolvedValue([
        { address: "2606:50c0:8000::153", family: 6 },
      ] as Awaited<ReturnType<typeof dns.lookup>>);
      const { resolveGithubCloneDnsHint } = await load();

      expect(
        await resolveGithubCloneDnsHint("https://github.com/owner/repo"),
      ).toBeNull();
    });

    it("returns null when DNS resolves no addresses", async () => {
      vi.mocked(dns.lookup).mockResolvedValue(
        [] as Awaited<ReturnType<typeof dns.lookup>>,
      );
      const { resolveGithubCloneDnsHint } = await load();

      expect(
        await resolveGithubCloneDnsHint("https://github.com/owner/repo"),
      ).toBeNull();
    });

    it("returns null when DNS resolution fails", async () => {
      vi.mocked(dns.lookup).mockRejectedValue(new Error("ENOTFOUND"));
      const { resolveGithubCloneDnsHint } = await load();

      expect(
        await resolveGithubCloneDnsHint("https://github.com/owner/repo"),
      ).toBeNull();
    });

    it("returns null when DNS stalls past the bounded window", async () => {
      vi.useFakeTimers();
      try {
        vi.mocked(dns.lookup).mockReturnValue(
          new Promise(() => {}) as never,
        );
        const { resolveGithubCloneDnsHint } = await load();

        const pending = resolveGithubCloneDnsHint(
          "https://github.com/owner/repo",
        );
        const assertion = expect(pending).resolves.toBeNull();
        await vi.advanceTimersByTimeAsync(3_500);
        await assertion;
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
