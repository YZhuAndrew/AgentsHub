import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();
const resolveRepoPathMock = vi.fn();
const isManagedRepoPathMock = vi.fn();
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

vi.mock("../../../src/main/services/skill-installer", () => ({
  SkillInstaller: {
    isManagedRepoPath: (...args: unknown[]) =>
      isManagedRepoPathMock(...args),
  },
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

beforeEach(() => {
  resolveRepoPathMock.mockReset().mockResolvedValue("/managed/writer");
  isManagedRepoPathMock.mockReset().mockReturnValue(true);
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

  it("rejects linked-local skills with LINKED_LOCAL_UNSUPPORTED", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    isManagedRepoPathMock.mockReturnValue(false);
    await expect(
      invoke(
        handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
        IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
        { skillId: "skill-1" },
      ),
    ).rejects.toMatchObject({ code: "LINKED_LOCAL_UNSUPPORTED" });
  });

  it("resolves the managed dir and delegates preview", async () => {
    const { handlers, IPC_CHANNELS } = await setupRepoPublishIpc();
    previewMock.mockResolvedValue({ upToDate: true, changes: [] });
    const result = await invoke(
      handlers.get(IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH)!,
      IPC_CHANNELS.SKILL_PREVIEW_REPO_PUBLISH,
      { skillId: "skill-1" },
    );
    expect(result).toEqual({ upToDate: true, changes: [] });
    expect(resolveRepoPathMock).toHaveBeenCalledWith(
      expect.anything(),
      "skill-1",
    );
    expect(previewMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skill: expect.objectContaining({ id: "skill-1" }),
        localDir: "/managed/writer",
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
    const [, , onProgress] = publishMock.mock.calls[0];
    expect(typeof onProgress).toBe("function");
    onProgress("cloning", 42);
    expect(senderMock.send).toHaveBeenCalledTimes(1);
    const [channel, payload] = senderMock.send.mock.calls[0];
    expect(channel).toBe(IPC_CHANNELS.SKILL_REPO_PUBLISH_PROGRESS);
    expect(payload).toMatchObject({
      phase: "cloning",
      clonePercent: 42,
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
