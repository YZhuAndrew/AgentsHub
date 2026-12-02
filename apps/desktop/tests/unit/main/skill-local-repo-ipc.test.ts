import { beforeEach, describe, expect, it, vi } from "vitest";
import { SKILL_PACKAGE_FINGERPRINT_ALGORITHM } from "@agentshub/shared/utils/skill-source-update";

const handleMock = vi.fn();
const saveRemoteGitSkillToLocalRepoBySkillIdMock = vi
  .fn()
  .mockResolvedValue("/managed/writer/repo");
const saveRemoteZipSkillToLocalRepoBySkillIdMock = vi
  .fn()
  .mockResolvedValue("/managed/zip-skill/repo");
const getRemoteGitSkillPackageFingerprintMock = vi
  .fn()
  .mockResolvedValue("remote-package-fingerprint");
const getRemoteGitSkillPackageSnapshotMock = vi.fn().mockResolvedValue({
  content: "# Remote writer\n",
  directoryFingerprint: "remote-package-fingerprint",
});
const getRemoteZipSkillPackageSnapshotMock = vi.fn().mockResolvedValue({
  content: "# Remote ZIP writer\n",
  directoryFingerprint: "remote-zip-package-fingerprint",
});
const getLocalSkillPackageSnapshotMock = vi.fn().mockResolvedValue({
  content: "# Local writer\n",
  directoryFingerprint: "local-package-fingerprint",
});
const computeRepoDirectoryFingerprintMock = vi
  .fn()
  .mockResolvedValue("fingerprint-after-copy");
const validateMaterializedSkillPackageMock = vi.fn().mockResolvedValue({
  fileCount: 1,
  totalBytes: 10,
});
const isManagedRepoPathMock = vi.fn().mockResolvedValue(true);
const ensureLocalRepoPathMock = vi
  .fn()
  .mockResolvedValue("/managed/writer/repo");
const renameLocalRepoPathByPathMock = vi.fn().mockResolvedValue(true);
const writeLocalRepoFileByPathMock = vi.fn().mockResolvedValue(true);
const deleteLocalRepoFileByPathMock = vi.fn().mockResolvedValue(true);
const createLocalRepoDirByPathMock = vi.fn().mockResolvedValue(true);
vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

vi.mock("../../../src/main/services/skill-installer", () => ({
  SkillInstaller: {
    saveRemoteGitSkillToLocalRepoBySkillId:
      saveRemoteGitSkillToLocalRepoBySkillIdMock,
    saveRemoteZipSkillToLocalRepoBySkillId:
      saveRemoteZipSkillToLocalRepoBySkillIdMock,
    getRemoteGitSkillPackageFingerprint:
      getRemoteGitSkillPackageFingerprintMock,
    getRemoteGitSkillPackageSnapshot: getRemoteGitSkillPackageSnapshotMock,
    getRemoteZipSkillPackageSnapshot: getRemoteZipSkillPackageSnapshotMock,
    getLocalSkillPackageSnapshot: getLocalSkillPackageSnapshotMock,
    listLocalRepoFilesByPath: vi.fn().mockResolvedValue([]),
    readLocalRepoFileByPath: vi.fn().mockResolvedValue(null),
    readLocalRepoFilesByPath: vi.fn().mockResolvedValue([]),
    renameLocalRepoPathByPath: renameLocalRepoPathByPathMock,
    writeLocalRepoFileByPath: writeLocalRepoFileByPathMock,
    deleteLocalRepoFileByPath: deleteLocalRepoFileByPathMock,
    createLocalRepoDirByPath: createLocalRepoDirByPathMock,
    isManagedRepoPath: isManagedRepoPathMock,
    materializeManagedRepoSymlink: vi.fn().mockResolvedValue(undefined),
    getPreferredLocalRepoPathForSkill: vi.fn(
      (skill: { id: string }) => `/managed/${skill.id}/repo`,
    ),
  },
}));

vi.mock("../../../src/main/services/skill-update-safety", () => ({
  SkillSafetyReviewRequiredError: class extends Error {},
}));

vi.mock("../../../src/main/services/skill-repo-sync", () => ({
  buildSkillSyncUpdateFromRepo: vi.fn(),
  computeRepoDirectoryFingerprint: computeRepoDirectoryFingerprintMock,
}));

vi.mock("../../../src/main/services/skill-package-validation", () => ({
  validateMaterializedSkillPackage: validateMaterializedSkillPackageMock,
}));

vi.mock("../../../src/main/ipc/skill/shared", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/main/ipc/skill/shared")
  >()),
  ensureLocalRepoPath: ensureLocalRepoPathMock,
  readCurrentFilesSnapshot: vi.fn().mockResolvedValue([]),
}));

type RegisteredHandlers = Record<
  string,
  (...args: unknown[]) => Promise<unknown>
>;

function createSkillDbMock() {
  return {
    getById: vi.fn(),
    update: vi.fn(),
    createVersion: vi.fn(),
  };
}

async function setupSkillLocalRepoIpc() {
  vi.resetModules();
  handleMock.mockReset();
  saveRemoteGitSkillToLocalRepoBySkillIdMock.mockClear();
  saveRemoteZipSkillToLocalRepoBySkillIdMock.mockClear();
  getRemoteGitSkillPackageFingerprintMock.mockClear();
  getRemoteGitSkillPackageSnapshotMock.mockClear();
  getRemoteZipSkillPackageSnapshotMock.mockClear();
  getLocalSkillPackageSnapshotMock.mockClear();
  computeRepoDirectoryFingerprintMock.mockClear();
  validateMaterializedSkillPackageMock.mockClear();
  isManagedRepoPathMock.mockReset();
  isManagedRepoPathMock.mockResolvedValue(true);
  ensureLocalRepoPathMock.mockReset();
  ensureLocalRepoPathMock.mockResolvedValue("/managed/writer/repo");
  renameLocalRepoPathByPathMock.mockClear();
  writeLocalRepoFileByPathMock.mockClear();
  deleteLocalRepoFileByPathMock.mockClear();
  createLocalRepoDirByPathMock.mockClear();

  const [{ registerSkillLocalRepoHandlers }, { IPC_CHANNELS }] =
    await Promise.all([
      import("../../../src/main/ipc/skill/local-repo-handlers"),
      import("@agentshub/shared/constants/ipc-channels"),
    ]);

  const db = createSkillDbMock();
  registerSkillLocalRepoHandlers({ db } as never);

  const handlers = Object.fromEntries(
    handleMock.mock.calls.map(([channel, handler]) => [channel, handler]),
  ) as RegisteredHandlers;

  return { db, handlers, IPC_CHANNELS };
}

describe("skill local repo IPC", () => {
  beforeEach(() => {
    handleMock.mockReset();
    getRemoteGitSkillPackageFingerprintMock.mockClear();
    getRemoteGitSkillPackageSnapshotMock.mockClear();
    getRemoteZipSkillPackageSnapshotMock.mockClear();
    getLocalSkillPackageSnapshotMock.mockClear();
    computeRepoDirectoryFingerprintMock.mockClear();
    validateMaterializedSkillPackageMock.mockClear();
    isManagedRepoPathMock.mockReset();
    isManagedRepoPathMock.mockResolvedValue(true);
    ensureLocalRepoPathMock.mockReset();
    ensureLocalRepoPathMock.mockResolvedValue("/managed/writer/repo");
    renameLocalRepoPathByPathMock.mockClear();
    writeLocalRepoFileByPathMock.mockClear();
    deleteLocalRepoFileByPathMock.mockClear();
    createLocalRepoDirByPathMock.mockClear();
  });

  it("returns a remote ZIP content and fingerprint snapshot", async () => {
    const { handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
    const options = { zipUrl: "https://example.com/writer.zip" };

    await expect(
      handlers[IPC_CHANNELS.SKILL_GET_REMOTE_ZIP_PACKAGE_SNAPSHOT](
        null,
        options,
      ),
    ).resolves.toEqual({
      content: "# Remote ZIP writer\n",
      directoryFingerprint: "remote-zip-package-fingerprint",
    });
    expect(getRemoteZipSkillPackageSnapshotMock).toHaveBeenCalledWith(options);
  });

  it.each([undefined, {}, { zipUrl: " " }])(
    "rejects invalid remote ZIP snapshot options: %j",
    async (options) => {
      const { handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
      await expect(
        handlers[IPC_CHANNELS.SKILL_GET_REMOTE_ZIP_PACKAGE_SNAPSHOT](
          null,
          options,
        ),
      ).rejects.toThrow(/requires a non-empty zipUrl/);
      expect(getRemoteZipSkillPackageSnapshotMock).not.toHaveBeenCalled();
    },
  );

  it("computes a local source package fingerprint through a validated IPC", async () => {
    const { handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
    computeRepoDirectoryFingerprintMock.mockResolvedValueOnce(
      "local-package-fingerprint",
    );

    await expect(
      handlers[IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_FINGERPRINT](
        null,
        "/tmp/local-writer",
      ),
    ).resolves.toBe("local-package-fingerprint");
    expect(validateMaterializedSkillPackageMock).toHaveBeenCalledWith(
      "/tmp/local-writer",
    );
    expect(computeRepoDirectoryFingerprintMock).toHaveBeenCalledWith(
      "/tmp/local-writer",
    );
    await expect(
      handlers[IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_FINGERPRINT](null, ""),
    ).rejects.toThrow(/non-empty localPath/);
  });

  it("returns a validated local content and fingerprint snapshot", async () => {
    const { handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();

    await expect(
      handlers[IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_SNAPSHOT](
        null,
        "/external/writer",
      ),
    ).resolves.toEqual({
      content: "# Local writer\n",
      directoryFingerprint: "local-package-fingerprint",
    });
    expect(getLocalSkillPackageSnapshotMock).toHaveBeenCalledWith(
      "/external/writer",
    );
  });

  it.each([undefined, null, "", " "])(
    "rejects an invalid local snapshot path: %j",
    async (localPath) => {
      const { handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
      await expect(
        handlers[IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_SNAPSHOT](
          null,
          localPath,
        ),
      ).rejects.toThrow(/requires a non-empty localPath/);
      expect(getLocalSkillPackageSnapshotMock).not.toHaveBeenCalled();
    },
  );

  it("rejects an invalid local source before computing a partial fingerprint", async () => {
    const { handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
    validateMaterializedSkillPackageMock.mockRejectedValueOnce(
      new Error("Skill package contains too many files"),
    );

    await expect(
      handlers[IPC_CHANNELS.SKILL_GET_LOCAL_PACKAGE_FINGERPRINT](
        null,
        "/tmp/oversized-writer",
      ),
    ).rejects.toThrow(/too many files/);
    expect(computeRepoDirectoryFingerprintMock).not.toHaveBeenCalled();
  });

  it.each([
    {
      channel: "SKILL_WRITE_LOCAL_FILE",
      invokeArgs: ["skill-writer", "scripts/main.ts", "updated content"],
      fsMock: writeLocalRepoFileByPathMock,
      expectedFsArgs: [
        "/managed/skill-writer/repo",
        "scripts/main.ts",
        "updated content",
      ],
    },
    {
      channel: "SKILL_RENAME_LOCAL_PATH",
      invokeArgs: ["skill-writer", "scripts/old.ts", "scripts/new.ts"],
      fsMock: renameLocalRepoPathByPathMock,
      expectedFsArgs: [
        "/managed/skill-writer/repo",
        "scripts/old.ts",
        "scripts/new.ts",
      ],
    },
    {
      channel: "SKILL_DELETE_LOCAL_FILE",
      invokeArgs: ["skill-writer", "scripts/main.ts"],
      fsMock: deleteLocalRepoFileByPathMock,
      expectedFsArgs: ["/managed/skill-writer/repo", "scripts/main.ts"],
    },
    {
      channel: "SKILL_CREATE_LOCAL_DIR",
      invokeArgs: ["skill-writer", "scripts"],
      fsMock: createLocalRepoDirByPathMock,
      expectedFsArgs: ["/managed/skill-writer/repo", "scripts"],
    },
  ])(
    "does not create an automatic version snapshot for local repo file operation $channel",
    async ({ channel, invokeArgs, fsMock, expectedFsArgs }) => {
      const { db, handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
      db.getById.mockReturnValue({
        id: "skill-writer",
        name: "writer",
        local_repo_path: "/managed/skill-writer/repo",
      });

      await expect(
        handlers[IPC_CHANNELS[channel as keyof typeof IPC_CHANNELS]](
          null,
          ...invokeArgs,
        ),
      ).resolves.toBe(true);

      expect(fsMock).toHaveBeenCalledWith(...expectedFsArgs);
      expect(db.createVersion).not.toHaveBeenCalled();
    },
  );

  it("writes linked external repo files without converting them to a managed path", async () => {
    const { db, handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
    db.getById.mockReturnValue({
      id: "skill-linked",
      name: "linked",
      local_repo_path: "/external/linked",
    });
    isManagedRepoPathMock.mockImplementation(async (repoPath: string) =>
      repoPath.startsWith("/managed/"),
    );
    ensureLocalRepoPathMock.mockResolvedValueOnce("/external/linked");

    await expect(
      handlers[IPC_CHANNELS.SKILL_WRITE_LOCAL_FILE](
        null,
        "skill-linked",
        "SKILL.md",
        "# Linked",
      ),
    ).resolves.toBe(true);

    expect(writeLocalRepoFileByPathMock).toHaveBeenCalledWith(
      "/external/linked",
      "SKILL.md",
      "# Linked",
    );
    expect(db.update).toHaveBeenCalledWith("skill-linked", {
      content: "# Linked",
      instructions: "# Linked",
      directory_fingerprint: "fingerprint-after-copy",
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    expect(db.update).not.toHaveBeenCalledWith(
      "skill-linked",
      expect.objectContaining({
        local_repo_path: "/managed/skill-linked/repo",
      }),
    );
  });

  it("updates skill metadata for SKILL.md saves without creating an automatic version", async () => {
    const { db, handlers, IPC_CHANNELS } = await setupSkillLocalRepoIpc();
    db.getById.mockReturnValue({
      id: "skill-writer",
      name: "writer",
      local_repo_path: "/managed/skill-writer/repo",
    });
    computeRepoDirectoryFingerprintMock.mockResolvedValueOnce(
      "fingerprint-after-save",
    );

    await handlers[IPC_CHANNELS.SKILL_WRITE_LOCAL_FILE](
      null,
      "skill-writer",
      "SKILL.md",
      "# Updated",
    );

    expect(writeLocalRepoFileByPathMock).toHaveBeenCalledWith(
      "/managed/skill-writer/repo",
      "SKILL.md",
      "# Updated",
    );
    expect(db.update).toHaveBeenCalledWith("skill-writer", {
      content: "# Updated",
      instructions: "# Updated",
      directory_fingerprint: "fingerprint-after-save",
      fingerprint_algorithm: SKILL_PACKAGE_FINGERPRINT_ALGORITHM,
    });
    expect(db.createVersion).not.toHaveBeenCalled();
  });
});
