import { gzipSync } from "fflate";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gitCloneMock = vi.hoisted(() => vi.fn());
const fetchRemoteBytesMock = vi.hoisted(() => vi.fn());

vi.mock("@/main/database", () => ({
  initDatabase: vi.fn(() => null),
}));

vi.mock("@/main/settings/settings-readers", () => ({
  readGithubTokenSetting: vi.fn(() => null),
}));

vi.mock("../../../src/main/services/skill-installer-utils", async (
  importOriginal,
) => {
  const actual =
    await importOriginal<
      typeof import("../../../src/main/services/skill-installer-utils")
    >();
  return {
    ...actual,
    gitClone: gitCloneMock,
  };
});

vi.mock("../../../src/main/services/skill-installer-remote", async (
  importOriginal,
) => {
  const actual =
    await importOriginal<
      typeof import("../../../src/main/services/skill-installer-remote")
    >();
  return {
    ...actual,
    fetchRemoteBytes: fetchRemoteBytesMock,
  };
});

import {
  buildCodeloadTarballUrl,
  cloneGitRepoWithCodeloadFallback,
} from "../../../src/main/services/skill-git-codeload";

/**
 * FR-CLD-001 (skill-git-codeload-fallback): a failed github.com clone falls
 * back to the codeload tarball into the same staging directory; any fallback
 * failure rethrows the original clone error; non-github hosts never fall
 * back.
 */

function tarHeader(filePath: string, size: number): Buffer {
  const buf = Buffer.alloc(512);
  buf.write(filePath.slice(0, 100), 0, "utf8");
  buf.write("0000644\0", 100, "utf8");
  buf.write("0000000\0", 108, "utf8");
  buf.write("0000000\0", 116, "utf8");
  buf.write(size.toString(8).padStart(11, "0") + "\0", 124, "utf8");
  buf.write("00000000000\0", 136, "utf8");
  buf.write("        ", 148, "utf8");
  buf.write("0", 156, "utf8");
  buf.write("ustar\0", 257, "utf8");
  buf.write("00", 263, "utf8");
  let sum = 0;
  for (const byte of buf) sum += byte;
  buf.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "utf8");
  return buf;
}

function tarBlock(content: Buffer | string): Buffer {
  const data = typeof content === "string" ? Buffer.from(content) : content;
  return Buffer.concat([
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
}

function githubTarball(): Buffer {
  const skillMd = "---\nname: demo\n---\nbody\n";
  const tar = Buffer.concat([
    tarHeader("demo-main/SKILL.md", Buffer.byteLength(skillMd)),
    tarBlock(skillMd),
    Buffer.alloc(512),
    Buffer.alloc(512),
  ]);
  return Buffer.from(gzipSync(tar));
}

describe("cloneGitRepoWithCodeloadFallback", () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await fs.mkdtemp(path.join(os.tmpdir(), "codeload-fallback-"));
    gitCloneMock.mockReset();
    fetchRemoteBytesMock.mockReset();
  });

  afterEach(async () => {
    await fs.rm(repoDir, { recursive: true, force: true });
  });

  it("builds codeload URLs only for github.com", () => {
    expect(
      buildCodeloadTarballUrl({
        host: "github.com",
        owner: "dontbesilent2025",
        repo: "dbskill",
        branch: "main",
      }),
    ).toBe(
      "https://codeload.github.com/dontbesilent2025/dbskill/tar.gz/main",
    );
    expect(
      buildCodeloadTarballUrl({ host: "github.com", owner: "o", repo: "r" }),
    ).toBe("https://codeload.github.com/o/r/tar.gz/HEAD");
    expect(
      buildCodeloadTarballUrl({
        host: "gitea.example.com",
        owner: "o",
        repo: "r",
        branch: "main",
      }),
    ).toBeNull();
  });

  it("falls back to the tarball when the clone fails", async () => {
    gitCloneMock.mockRejectedValue(new Error("clone timed out"));
    fetchRemoteBytesMock.mockResolvedValue(githubTarball());
    const stageMessages: string[] = [];

    await cloneGitRepoWithCodeloadFallback({
      host: "github.com",
      owner: "dontbesilent2025",
      repo: "dbskill",
      cloneUrl: "https://github.com/dontbesilent2025/dbskill",
      branch: "main",
      repoDir,
      onStageMessage: (message) => stageMessages.push(message),
    });

    expect(fetchRemoteBytesMock).toHaveBeenCalledWith(
      "https://codeload.github.com/dontbesilent2025/dbskill/tar.gz/main",
      0,
      { githubToken: null },
    );
    expect(stageMessages).toEqual(["downloading-repository-archive"]);
    await expect(
      fs.readFile(path.join(repoDir, "SKILL.md"), "utf8"),
    ).resolves.toContain("body");
  });

  it("does not clone again when the clone succeeds", async () => {
    gitCloneMock.mockResolvedValue(undefined);
    fetchRemoteBytesMock.mockResolvedValue(githubTarball());

    await cloneGitRepoWithCodeloadFallback({
      host: "github.com",
      owner: "o",
      repo: "r",
      cloneUrl: "https://github.com/o/r",
      repoDir,
    });

    expect(gitCloneMock).toHaveBeenCalledTimes(1);
    expect(fetchRemoteBytesMock).not.toHaveBeenCalled();
  });

  it("rethrows the original clone error when the tarball also fails", async () => {
    gitCloneMock.mockRejectedValue(new Error("clone timed out"));
    fetchRemoteBytesMock.mockRejectedValue(new Error("codeload unreachable"));

    await expect(
      cloneGitRepoWithCodeloadFallback({
        host: "github.com",
        owner: "o",
        repo: "r",
        cloneUrl: "https://github.com/o/r",
        repoDir,
      }),
    ).rejects.toThrow("clone timed out");
  });

  it("never falls back for non-github hosts", async () => {
    gitCloneMock.mockRejectedValue(new Error("gitea down"));

    await expect(
      cloneGitRepoWithCodeloadFallback({
        host: "gitea.example.com",
        owner: "o",
        repo: "r",
        cloneUrl: "https://gitea.example.com/o/r",
        repoDir,
      }),
    ).rejects.toThrow("gitea down");

    expect(fetchRemoteBytesMock).not.toHaveBeenCalled();
  });
});
