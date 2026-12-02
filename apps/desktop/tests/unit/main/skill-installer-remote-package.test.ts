/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillSafetyReport } from "@agentshub/shared/types";
import * as nodeFs from "node:fs";
import * as os from "node:os";
import * as nodePath from "node:path";

const mocks = vi.hoisted(() => ({
  mkdtemp: vi.fn(),
  readFile: vi.fn(),
  rm: vi.fn(),
  initSkillsDir: vi.fn(),
  fileExists: vi.fn(),
  isPathWithin: vi.fn(),
  resolveSingleSkillDirFromRepo: vi.fn(),
  resolveSkillDirFromRepo: vi.fn(),
  readLocalRepoFileBuffersByPath: vi.fn(),
  copyRepoByPathToDirectory: vi.fn(),
  saveToLocalRepoBySkillId: vi.fn(),
  fetchRemoteBytes: vi.fn(),
  validateMaterializedSkillPackage: vi.fn(),
  extractSkillZipArchive: vi.fn(),
  assertStagedRemoteSkillPackageSafe: vi.fn(),
}));

// Only the staging primitives are mocked; the clone cache needs real
// stat/mkdir/readdir against the temporary user-data root configured below.
vi.mock("fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs/promises")>();
  return {
    ...actual,
    mkdtemp: mocks.mkdtemp,
    readFile: mocks.readFile,
    rm: mocks.rm,
  };
});

vi.mock("../../../src/main/services/skill-installer-internal", () => ({
  initSkillsDir: mocks.initSkillsDir,
  getSkillsDirAccessor: () => "/skills",
  fileExists: mocks.fileExists,
  isPathWithin: mocks.isPathWithin,
}));

vi.mock("../../../src/main/services/skill-installer-discovery", () => ({
  resolveSingleSkillDirFromRepo: mocks.resolveSingleSkillDirFromRepo,
  resolveSkillDirFromRepo: mocks.resolveSkillDirFromRepo,
}));

vi.mock("../../../src/main/services/skill-installer-repo", () => ({
  readLocalRepoFileBuffersByPath: mocks.readLocalRepoFileBuffersByPath,
  copyRepoByPathToDirectory: mocks.copyRepoByPathToDirectory,
}));

vi.mock("../../../src/main/services/skill-installer-replacement", () => ({
  saveToLocalRepoBySkillId: mocks.saveToLocalRepoBySkillId,
}));

vi.mock("../../../src/main/services/skill-installer-remote", () => ({
  fetchRemoteBytes: mocks.fetchRemoteBytes,
}));

vi.mock("../../../src/main/services/skill-package-validation", () => ({
  validateMaterializedSkillPackage: mocks.validateMaterializedSkillPackage,
}));

vi.mock("../../../src/main/services/skill-archive-extractor", () => ({
  extractSkillZipArchive: mocks.extractSkillZipArchive,
}));

vi.mock("../../../src/main/services/skill-update-safety", () => ({
  assertStagedRemoteSkillPackageSafe: mocks.assertStagedRemoteSkillPackageSafe,
}));

import {
  configureRuntimePaths,
  resetRuntimePaths,
} from "../../../src/main/runtime-paths";
import {
  getRemoteZipSkillPackageSnapshot,
  saveRemoteZipSkillPackage,
  type RemotePackageSkill,
} from "../../../src/main/services/skill-installer-remote-package";

const safeReport: SkillSafetyReport = {
  level: "safe",
  summary: "Safe",
  findings: [],
  recommendedAction: "allow",
  scannedAt: 1,
  checkedFileCount: 1,
  scanMethod: "preflight",
};

function createRemoteSkill(
  overrides: Partial<RemotePackageSkill> = {},
): RemotePackageSkill {
  return {
    id: "skill-writer",
    name: "writer",
    source_id: undefined,
    source_url: "https://gitea.example.com/team/skills",
    source_directory: undefined,
    ...overrides,
  };
}

describe("remote Skill package adapter", () => {
let userDataDir: string;

beforeEach(() => {
  vi.clearAllMocks();
  userDataDir = nodeFs.mkdtempSync(
    nodePath.join(os.tmpdir(), "remote-package-"),
  );
  configureRuntimePaths({ userDataPath: userDataDir });
  mocks.mkdtemp.mockImplementation(async (prefix: string) => `${prefix}op`);
    mocks.readFile.mockResolvedValue("# Writer\n\nFrom private Gitea\n");
    mocks.rm.mockResolvedValue(undefined);
    mocks.initSkillsDir.mockResolvedValue(undefined);
    mocks.fileExists.mockResolvedValue(true);
    mocks.isPathWithin.mockReturnValue(true);
    mocks.resolveSingleSkillDirFromRepo.mockResolvedValue("/clone/skill");
    mocks.resolveSkillDirFromRepo.mockResolvedValue("/clone/skill");
    mocks.readLocalRepoFileBuffersByPath.mockResolvedValue([
      { path: "SKILL.md", data: Buffer.from("# Writer\n") },
    ]);
    mocks.copyRepoByPathToDirectory.mockResolvedValue("/target/repo");
    mocks.saveToLocalRepoBySkillId.mockResolvedValue("/managed/repo");
    mocks.fetchRemoteBytes.mockResolvedValue(new Uint8Array([1]));
    mocks.validateMaterializedSkillPackage.mockResolvedValue({
      fileCount: 1,
      totalBytes: 9,
    });
    mocks.extractSkillZipArchive.mockResolvedValue(undefined);
    mocks.assertStagedRemoteSkillPackageSafe.mockResolvedValue(safeReport);
  });

  afterEach(() => {
    resetRuntimePaths();
    nodeFs.rmSync(userDataDir, { recursive: true, force: true });
  });

  it("returns content and fingerprint from one extracted ZIP snapshot", async () => {
    const fetchArchive = vi.fn().mockResolvedValue(new Uint8Array([7, 8, 9]));

    const result = await getRemoteZipSkillPackageSnapshot(
      { zipUrl: "https://example.com/writer.zip" },
      fetchArchive,
    );

    expect(result).toEqual(
      expect.objectContaining({
        content: "# Writer\n",
        directoryFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
    expect(fetchArchive).toHaveBeenCalledTimes(1);
    expect(mocks.extractSkillZipArchive).toHaveBeenCalledTimes(1);
    expect(mocks.resolveSingleSkillDirFromRepo).toHaveBeenCalledTimes(1);
    expect(mocks.validateMaterializedSkillPackage).toHaveBeenCalledTimes(1);
    expect(mocks.rm).toHaveBeenCalled();
  });

  it("sanitizes a URL-derived Zip identity and uses the default fetcher", async () => {
    mocks.rm.mockRejectedValueOnce(new Error("cleanup deferred"));
    const result = await saveRemoteZipSkillPackage(createRemoteSkill(), {
      zipUrl:
        "https://user:secret@example.com/writer.zip?token=secret#fragment",
    });

    expect(result).toBe("/managed/repo");
    expect(mocks.fetchRemoteBytes).toHaveBeenCalledWith(
      "https://user:secret@example.com/writer.zip?token=secret#fragment",
    );
    expect(mocks.assertStagedRemoteSkillPackageSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceKey: "zip:https://example.com/writer.zip",
      }),
    );
  });

  it("falls back to Skill identity for a non-URL Zip source", async () => {
    const onSafetyReport = vi.fn();
    await saveRemoteZipSkillPackage(
      createRemoteSkill(),
      { zipUrl: "custom-package", onSafetyReport },
      vi.fn().mockResolvedValue(new Uint8Array([2])),
    );

    expect(mocks.assertStagedRemoteSkillPackageSafe).toHaveBeenCalledWith(
      expect.objectContaining({ sourceKey: "zip:skill:skill-writer" }),
    );
    expect(onSafetyReport).toHaveBeenCalledWith(safeReport);
  });

  it("uses an exact source id for Zip review and rejects empty package URLs", async () => {
    await saveRemoteZipSkillPackage(
      createRemoteSkill({ source_id: " exact-source " }),
      { zipUrl: "https://example.com/writer.zip" },
      vi.fn().mockResolvedValue(new Uint8Array([3])),
    );
    expect(mocks.assertStagedRemoteSkillPackageSafe).toHaveBeenCalledWith(
      expect.objectContaining({ sourceKey: "exact-source" }),
    );

    await expect(
      saveRemoteZipSkillPackage(createRemoteSkill(), { zipUrl: "  " }),
    ).rejects.toThrow(/URL is required/);
  });
});
