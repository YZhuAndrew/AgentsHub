import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();
const resolveRepoPathMock = vi.fn();
const resolveGitTargetMock = vi.fn();
const previewMock = vi.fn();
const publishMock = vi.fn();
const senderMock = { send: vi.fn() };

vi.mock("electron", () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

vi.mock("../../../src/main/ipc/skill/shared", () => ({
  resolveRepoPath: (...args: unknown[]) => resolveRepoPathMock(...args),
}));

vi.mock("../../../src/main/services/skill-library-resolve", () => ({
  resolveLibrarySkillGitTarget: (...args: unknown[]) =>
    resolveGitTargetMock(...args),
}));

vi.mock("../../../src/main/services/skill-repo-publish", () => ({
  previewSkillRepoPublish: (...args: unknown[]) => previewMock(...args),
  publishSkillToGitRepo: (...args: unknown[]) => publishMock(...args),
  SkillRepoPublishError: class extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(`[${code}] ${message}`);
      this.code = code;
    }
  },
}));

const SKILL = {
  id: "skill-1",
  name: "writer",
  source_url: "https://github.com/YZhu/Skills/tree/main/skills/writer",
  source_branch: "main",
  source_directory: "skills/writer",
};

function createSkillDbMock() {
  return {
    getById: vi.fn((id: string) => ({ ...SKILL, id })),
  };
}

async function setupRepoPublishIpc() {
  vi.resetModules();
  handleMock.mockReset();
  const [{ registerSkillRepoPublishHandlers }, { IPC_CHANNELS }] =
    await Promise.all([
      import("../../../src/main/ipc/skill/repo-publish-handlers"),
      import("@agentshub/shared/constants/ipc-channels"),
    ]);
  const db = createSkillDbMock();
  registerSkillRepoPublishHandlers({ db });
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  for (const call of handleMock.mock.calls) {
    handlers.set(call[0] as string, call[1]);
  }
  return { handlers, IPC_CHANNELS, db };
}

function invoke(
  handler: (...args: unknown[]) => unknown,
  channel: string,
  request: unknown,
) {
  return handler(
    { sender: senderMock },
    request,
  ) as Promise<unknown>;
}

let gitRepoDir: string;
let plainDir: string;

beforeEach(() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-publish-ipc-"));
  gitRepoDir = path.join(tmp, "repo-unit");
  fs.mkdirSync(path.join(gitRepoDir, ".git"), { recursive: true });
  plainDir = path.join(tmp, "plain");
  fs.mkdirSync(plainDir, { recursive: true });
  resolveRepoPathMock.mockReset().mockResolvedValue(gitRepoDir);
  resolveGitTargetMock.mockReset().mockReturnValue({
    localDir: path.join(gitRepoDir, "writer"),
    repoDir: gitRepoDir,
    subDirectory: "writer",
    sourceBranch: "main",
    sourceUrl: SKILL.source_url,
  });
  previewMock.mockReset();
  publishMock.mockReset();
  senderMock.send.mockReset();
});

describe("registerSkillRepoPublishHandlers", () => {
  it("registers the preview and publish channels", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    expect(handlers.has(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)).toBe(true);
    expect(handlers.has(IPC_CHANNELS.SKILL_PUBLISH_TO_REPO)).toBe(true);
  });

  it("rejects a preview request without a skillId", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    await expect(
      invoke(
        handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
        IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
        {},
      ),
    ).rejects.toThrowError(/requires a non-empty skillId/);
  });

  it("rejects a preview for an unknown skill", async () => {
    const { handlers, IPC_CHANNELS, db } = await setupRepoPublishIpc();
    db.getById.mockReturnValue(undefined);
    await expect(
      invoke(
        handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
        IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
        { skillId: "ghost" },
      ),
    ).rejects.toMatchObject({ code: "LOCAL_DIR_MISSING" });
  });

  it("rejects skills outside the active skill library", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    resolveGitTargetMock.mockReturnValue(null);
    await expect(
      invoke(
        handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
        IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
        { skillId: "skill-1" },
      ),
    ).rejects.toMatchObject({ code: "INVALID_DIRECTORY" });
  });

  it("rejects a plain (non-git) library directory", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    resolveGitTargetMock.mockReturnValue({
      localDir: plainDir,
      repoDir: plainDir,
      subDirectory: "",
      sourceBranch: "main",
      sourceUrl: SKILL.source_url,
    });
    await expect(
      invoke(
        handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
        IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
        { skillId: "skill-1" },
      ),
    ).rejects.toMatchObject({ code: "INVALID_DIRECTORY" });
  });

  it("resolves the git target and delegates preview", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    previewMock.mockResolvedValue({ upToDate: true, changes: [] });
    const result = await invoke(
      handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
      IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
      { skillId: "skill-1" },
    );
    expect(result).toEqual({ upToDate: true, changes: [] });
    expect(previewMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skill: expect.objectContaining({ id: "skill-1" }),
        target: expect.objectContaining({
          localDir: path.join(gitRepoDir, "writer"),
          repoDir: gitRepoDir,
          subDirectory: "writer",
          branch: "main",
          remoteUrl: "https://github.com/YZhu/Skills",
        }),
      }),
    );
  });

  it("forwards publish with progress emitter when requestId present", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    publishMock.mockResolvedValue({
      skillId: "skill-1",
      commitSha: "sha",
      branch: "main",
      pushed: true,
    });
    const result = await invoke(
      handlers.get(IPC_CHANNELS.SKILL_PUBLISH_TO_REPO)!,
      IPC_CHANNELS.SKILL_PUBLISH_TO_REPO,
      { skillId: "skill-1", requestId: "req-1" },
    );
    expect(result).toMatchObject({ pushed: true });
    expect(publishMock).toHaveBeenCalledTimes(1);
    const [options, onProgress] = publishMock.mock.calls[0];
    expect(options).toMatchObject({
      skill: expect.objectContaining({ id: "skill-1" }),
      message: undefined,
    });
    expect(typeof onProgress).toBe("function");
    onProgress("pushing");
    expect(senderMock.send).toHaveBeenCalledTimes(1);
    const [channel, payload] = senderMock.send.mock.calls[0];
    expect(channel).toBe(IPC_CHANNELS.SKILL_REPO_PUBLISH_PROGRESS);
    expect(payload).toMatchObject({
      phase: "pushing",
      requestId: "req-1",
    });
  });

  it("rejects a non-string message", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    await expect(
      invoke(
        handlers.get(IPC_CHANNELS.SKILL_PUBLISH_TO_REPO)!,
        IPC_CHANNELS.SKILL_PUBLISH_TO_REPO,
        { skillId: "skill-1", message: 42 },
      ),
    ).rejects.toThrowError(/message to be a string/);
  });
});
