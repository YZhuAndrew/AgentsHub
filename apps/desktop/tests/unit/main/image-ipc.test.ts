/**
 * @vitest-environment node
 */
import { EventEmitter } from "events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn();
const showOpenDialogMock = vi.fn();
const fromWebContentsMock = vi.fn();
const openPathMock = vi.fn();
const mkdirMock = vi.fn().mockResolvedValue(undefined);
const copyFileMock = vi.fn().mockResolvedValue(undefined);
const writeFileMock = vi.fn().mockResolvedValue(undefined);
const accessMock = vi.fn().mockResolvedValue(undefined);
const readdirMock = vi.fn().mockResolvedValue([]);
const statMock = vi.fn();
const readFileMock = vi.fn();
const unlinkMock = vi.fn();
const uuidMock = vi.fn();
const resolvePublicAddressMock = vi.fn();
const isBlockedHostnameMock = vi.fn().mockReturnValue(false);
const httpRequestMock = vi.fn();
const httpsRequestMock = vi.fn();

vi.mock("electron", () => ({
  BrowserWindow: {
    fromWebContents: fromWebContentsMock,
  },
  ipcMain: {
    handle: handleMock,
  },
  dialog: {
    showOpenDialog: showOpenDialogMock,
  },
  shell: {
    openPath: openPathMock,
  },
}));

vi.mock("fs/promises", () => {
  const fsModule = {
    mkdir: mkdirMock,
    copyFile: copyFileMock,
    writeFile: writeFileMock,
    access: accessMock,
    readdir: readdirMock,
    stat: statMock,
    readFile: readFileMock,
    unlink: unlinkMock,
  };

  return {
    ...fsModule,
    default: fsModule,
  };
});

vi.mock("uuid", () => ({
  v4: uuidMock,
}));

vi.mock("http", () => ({
  default: { request: httpRequestMock },
  request: httpRequestMock,
}));

vi.mock("https", () => ({
  default: { request: httpsRequestMock },
  request: httpsRequestMock,
}));

vi.mock("../../../src/main/runtime-paths", () => ({
  getImagesDir: () => "/tmp/prompthub-images",
  getVideosDir: () => "/tmp/prompthub-videos",
}));

vi.mock("../../../src/main/services/skill-installer-remote", () => ({
  resolvePublicAddress: resolvePublicAddressMock,
  isBlockedHostname: isBlockedHostnameMock,
}));

type RegisteredHandlers = Record<
  string,
  (...args: unknown[]) => Promise<unknown>
>;

function createResponse(options: {
  statusCode: number;
  headers?: Record<string, string>;
  chunks?: Buffer[];
}) {
  const response = new EventEmitter() as EventEmitter & {
    statusCode?: number;
    headers: Record<string, string>;
    resume: ReturnType<typeof vi.fn>;
    destroy: (error?: Error) => void;
  };

  response.statusCode = options.statusCode;
  response.headers = options.headers ?? {};
  response.resume = vi.fn();
  response.destroy = (error?: Error) => {
    if (error) {
      response.emit("error", error);
    }
  };

  process.nextTick(() => {
    for (const chunk of options.chunks ?? []) {
      response.emit("data", chunk);
    }
    if (options.statusCode === 200) {
      response.emit("end");
    }
  });

  return response;
}

function createRequestMock(response: ReturnType<typeof createResponse>) {
  return vi.fn(
    (
      _options,
      callback: (response: ReturnType<typeof createResponse>) => void,
    ) => {
      const request = new EventEmitter() as EventEmitter & {
        end: () => void;
        destroy: (error?: Error) => void;
      };

      request.end = () => {
        callback(response);
      };
      request.destroy = (error?: Error) => {
        if (error) {
          request.emit("error", error);
        }
      };

      return request;
    },
  );
}

async function setupImageIpc() {
  vi.resetModules();
  handleMock.mockReset();
  showOpenDialogMock.mockReset();
  fromWebContentsMock.mockReset();
  openPathMock.mockReset();
  mkdirMock.mockClear();
  copyFileMock.mockClear();
  writeFileMock.mockClear();
  accessMock.mockClear();
  readdirMock.mockClear();
  statMock.mockClear();
  readFileMock.mockClear();
  unlinkMock.mockClear();
  uuidMock.mockReset();
  resolvePublicAddressMock.mockReset();
  isBlockedHostnameMock.mockReset();
  isBlockedHostnameMock.mockReturnValue(false);
  httpRequestMock.mockReset();
  httpsRequestMock.mockReset();

  const [{ registerImageIPC }, { IPC_CHANNELS }] = await Promise.all([
    import("../../../src/main/ipc/image.ipc"),
    import("@agentshub/shared/constants/ipc-channels"),
  ]);

  registerImageIPC();

  const handlers = Object.fromEntries(
    handleMock.mock.calls.map(([channel, handler]) => [channel, handler]),
  ) as RegisteredHandlers;

  return { handlers, IPC_CHANNELS };
}

describe("image IPC", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("owns image and video pickers with the invoking window", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    const sender = { id: "renderer-web-contents" };
    const owner = { id: "prompt-window" };
    fromWebContentsMock.mockReturnValue(owner);
    showOpenDialogMock.mockResolvedValue({ canceled: true, filePaths: [] });

    await handlers[IPC_CHANNELS.DIALOG_SELECT_IMAGE]({ sender });
    await handlers[IPC_CHANNELS.DIALOG_SELECT_VIDEO]({ sender });

    expect(fromWebContentsMock).toHaveBeenNthCalledWith(1, sender);
    expect(fromWebContentsMock).toHaveBeenNthCalledWith(2, sender);
    expect(showOpenDialogMock).toHaveBeenNthCalledWith(
      1,
      owner,
      expect.objectContaining({ properties: ["openFile", "multiSelections"] }),
    );
    expect(showOpenDialogMock).toHaveBeenNthCalledWith(
      2,
      owner,
      expect.objectContaining({ properties: ["openFile", "multiSelections"] }),
    );
  });

  it("falls back to a parentless image picker when the sender has no window", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    const sender = { id: "detached-web-contents" };
    fromWebContentsMock.mockReturnValue(null);
    showOpenDialogMock.mockResolvedValue({ canceled: true, filePaths: [] });

    await handlers[IPC_CHANNELS.DIALOG_SELECT_IMAGE]({ sender });

    expect(showOpenDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [
          {
            name: "Images",
            extensions: ["jpg", "png", "gif", "jpeg", "webp"],
          },
        ],
      }),
    );
  });

  it("only saves image paths that came from the file picker", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    showOpenDialogMock.mockResolvedValue({
      canceled: false,
      filePaths: ["/Users/demo/Pictures/allowed.png"],
    });
    uuidMock.mockReturnValue("saved-image");

    await expect(
      handlers[IPC_CHANNELS.DIALOG_SELECT_IMAGE](null),
    ).resolves.toEqual(["/Users/demo/Pictures/allowed.png"]);

    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE](null, [
        "/Users/demo/Pictures/other.png",
      ]),
    ).resolves.toEqual([]);
    expect(copyFileMock).not.toHaveBeenCalled();

    await expect(
      handlers[IPC_CHANNELS.DIALOG_SELECT_IMAGE](null),
    ).resolves.toEqual(["/Users/demo/Pictures/allowed.png"]);

    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE](null, [
        "/Users/demo/Pictures/allowed.png",
      ]),
    ).resolves.toEqual(["saved-image.png"]);
    expect(copyFileMock).toHaveBeenCalledWith(
      "/Users/demo/Pictures/allowed.png",
      "/tmp/prompthub-images/saved-image.png",
    );
  });

  it("only saves video paths that came from the file picker", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    showOpenDialogMock.mockResolvedValue({
      canceled: false,
      filePaths: ["/Users/demo/Movies/allowed.mp4"],
    });
    uuidMock.mockReturnValue("saved-video");

    await expect(
      handlers[IPC_CHANNELS.DIALOG_SELECT_VIDEO](null),
    ).resolves.toEqual(["/Users/demo/Movies/allowed.mp4"]);

    await expect(
      handlers[IPC_CHANNELS.VIDEO_SAVE](null, ["/Users/demo/Movies/other.mp4"]),
    ).resolves.toEqual([]);
    expect(copyFileMock).not.toHaveBeenCalled();

    await expect(
      handlers[IPC_CHANNELS.DIALOG_SELECT_VIDEO](null),
    ).resolves.toEqual(["/Users/demo/Movies/allowed.mp4"]);

    await expect(
      handlers[IPC_CHANNELS.VIDEO_SAVE](null, [
        "/Users/demo/Movies/allowed.mp4",
      ]),
    ).resolves.toEqual(["saved-video.mp4"]);
    expect(copyFileMock).toHaveBeenCalledWith(
      "/Users/demo/Movies/allowed.mp4",
      "/tmp/prompthub-videos/saved-video.mp4",
    );
  });

  it("rejects unsupported video extensions even when selected by the picker", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    showOpenDialogMock.mockResolvedValue({
      canceled: false,
      filePaths: ["/Users/demo/Movies/not-actually-video.txt"],
    });

    await expect(
      handlers[IPC_CHANNELS.DIALOG_SELECT_VIDEO](null),
    ).resolves.toEqual(["/Users/demo/Movies/not-actually-video.txt"]);

    await expect(
      handlers[IPC_CHANNELS.VIDEO_SAVE](null, [
        "/Users/demo/Movies/not-actually-video.txt",
      ]),
    ).resolves.toEqual([]);
    expect(copyFileMock).not.toHaveBeenCalled();
  });

  it("reports image open failures returned by the OS shell", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    openPathMock.mockResolvedValue(
      "No application is associated with the file",
    );

    await expect(
      handlers[IPC_CHANNELS.IMAGE_OPEN](null, "saved-image.png"),
    ).resolves.toBe(false);

    expect(openPathMock).toHaveBeenCalledWith(
      "/tmp/prompthub-images/saved-image.png",
    );
  });

  it("reports video open failures returned by the OS shell", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    openPathMock.mockResolvedValue(
      "No application is associated with the file",
    );

    await expect(
      handlers[IPC_CHANNELS.VIDEO_OPEN](null, "saved-video.mp4"),
    ).resolves.toBe(false);

    expect(openPathMock).toHaveBeenCalledWith(
      "/tmp/prompthub-videos/saved-video.mp4",
    );
  });

  it("fails media path operations safely for unsafe file names", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();

    for (const unsafeName of [
      "../secret.mp4",
      "nested/secret.mp4",
      "nested\\secret.mp4",
      "safe..mp4",
      "video.mp4:ads",
      "",
    ]) {
      await expect(
        handlers[IPC_CHANNELS.VIDEO_GET_PATH](null, unsafeName),
      ).resolves.toBeNull();
      await expect(
        handlers[IPC_CHANNELS.VIDEO_OPEN](null, unsafeName),
      ).resolves.toBe(false);
      await expect(
        handlers[IPC_CHANNELS.VIDEO_EXISTS](null, unsafeName),
      ).resolves.toBe(false);
    }

    expect(openPathMock).not.toHaveBeenCalled();
    expect(accessMock).not.toHaveBeenCalled();

    await expect(
      handlers[IPC_CHANNELS.VIDEO_GET_PATH](null, "safe-video.mp4"),
    ).resolves.toBe("/tmp/prompthub-videos/safe-video.mp4");
  });

  it("detects dropped image bytes and rejects invalid or oversized media content", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    uuidMock.mockReturnValue("buffer-image");

    const imageBytes = Buffer.from("89504e470d0a1a0a00000000", "hex");
    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE_BUFFER](null, imageBytes),
    ).resolves.toBe("buffer-image.png");
    expect(writeFileMock).toHaveBeenCalledWith(
      "/tmp/prompthub-images/buffer-image.png",
      imageBytes,
    );

    writeFileMock.mockClear();
    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE_BUFFER](
        null,
        Buffer.from([0xff, 0xd8, 0xff, 0x00]),
      ),
    ).resolves.toBe("buffer-image.jpg");
    expect(writeFileMock).toHaveBeenCalledWith(
      "/tmp/prompthub-images/buffer-image.jpg",
      Buffer.from([0xff, 0xd8, 0xff, 0x00]),
    );

    writeFileMock.mockClear();
    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE_BUFFER](null, new Uint8Array([1, 2, 3])),
    ).resolves.toBeNull();
    expect(writeFileMock).not.toHaveBeenCalled();

    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE_BUFFER](
        null,
        new Uint8Array(20 * 1024 * 1024 + 1),
      ),
    ).resolves.toBeNull();
    expect(writeFileMock).not.toHaveBeenCalled();
  });

  it("rejects invalid and oversized base64 media saves before writing files", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    accessMock.mockRejectedValue(new Error("missing"));

    await expect(
      handlers[IPC_CHANNELS.IMAGE_SAVE_BASE64](
        null,
        "image.png",
        "not-base64!",
      ),
    ).resolves.toBe(false);
    await expect(
      handlers[IPC_CHANNELS.VIDEO_SAVE_BASE64](
        null,
        "video.mp4",
        "A".repeat(27_962_028),
      ),
    ).resolves.toBe(false);

    expect(writeFileMock).not.toHaveBeenCalled();
  });

  it("blocks redirected downloads before writing files when the target host is not public", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    uuidMock.mockReturnValue("downloaded-image");
    resolvePublicAddressMock.mockImplementation(async (hostname: string) => {
      if (hostname === "blocked.test") {
        throw new Error("Access to internal network addresses is not allowed");
      }
      return { address: "203.0.113.10", family: 4 };
    });

    httpsRequestMock.mockImplementation(
      createRequestMock(
        createResponse({
          statusCode: 302,
          headers: {
            location: "https://blocked.test/private.png",
          },
        }),
      ),
    );

    await expect(
      handlers[IPC_CHANNELS.IMAGE_DOWNLOAD](
        null,
        "https://example.com/wallpaper.png",
      ),
    ).resolves.toBeNull();

    expect(
      resolvePublicAddressMock.mock.calls.map(([hostname]) => hostname),
    ).toEqual(["example.com", "example.com", "blocked.test"]);
    expect(writeFileMock).not.toHaveBeenCalled();
  });

  it("rejects remote image downloads without an image extension or image content type", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    uuidMock.mockReturnValue("downloaded-image");
    resolvePublicAddressMock.mockResolvedValue({
      address: "203.0.113.10",
      family: 4,
    });

    httpsRequestMock.mockImplementation(
      createRequestMock(
        createResponse({
          statusCode: 200,
          headers: {},
          chunks: [Buffer.from("<html>not an image</html>")],
        }),
      ),
    );

    await expect(
      handlers[IPC_CHANNELS.IMAGE_DOWNLOAD](null, "https://example.com/render"),
    ).resolves.toBeNull();

    expect(writeFileMock).not.toHaveBeenCalled();
  });

  it("clears image files while ignoring entries that cannot be unlinked", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    accessMock.mockResolvedValue(undefined);
    readdirMock.mockResolvedValue(["safe.png", "nested"]);
    unlinkMock.mockImplementation(async (targetPath: string) => {
      if (targetPath.endsWith("/nested")) {
        throw new Error("EISDIR");
      }
    });

    await expect(handlers[IPC_CHANNELS.IMAGE_CLEAR](null)).resolves.toBe(true);

    expect(unlinkMock).toHaveBeenCalledWith("/tmp/prompthub-images/safe.png");
    expect(unlinkMock).toHaveBeenCalledWith("/tmp/prompthub-images/nested");
  });

  it("clears video files while ignoring entries that cannot be unlinked", async () => {
    const { handlers, IPC_CHANNELS } = await setupImageIpc();
    accessMock.mockResolvedValue(undefined);
    readdirMock.mockResolvedValue(["safe.mp4", "nested"]);
    unlinkMock.mockImplementation(async (targetPath: string) => {
      if (targetPath.endsWith("/nested")) {
        throw new Error("EISDIR");
      }
    });

    await expect(handlers[IPC_CHANNELS.VIDEO_CLEAR](null)).resolves.toBe(true);

    expect(unlinkMock).toHaveBeenCalledWith("/tmp/prompthub-videos/safe.mp4");
    expect(unlinkMock).toHaveBeenCalledWith("/tmp/prompthub-videos/nested");
  });

  describe("base64 read size cap", () => {
    it("returns base64 for files within the save cap", async () => {
      const { handlers, IPC_CHANNELS } = await setupImageIpc();
      accessMock.mockResolvedValue(undefined);
      statMock.mockResolvedValue({ size: 10 });
      readFileMock.mockResolvedValue(Buffer.from("tiny-image"));

      await expect(
        handlers[IPC_CHANNELS.IMAGE_READ_BASE64](null, "tiny.png"),
      ).resolves.toBe(Buffer.from("tiny-image").toString("base64"));
      await expect(
        handlers[IPC_CHANNELS.VIDEO_READ_BASE64](null, "tiny.mp4"),
      ).resolves.toBe(Buffer.from("tiny-image").toString("base64"));
    });

    it("rejects over-cap media without reading the file", async () => {
      const { handlers, IPC_CHANNELS } = await setupImageIpc();
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      accessMock.mockResolvedValue(undefined);
      statMock.mockResolvedValue({ size: 20 * 1024 * 1024 + 1 });

      await expect(
        handlers[IPC_CHANNELS.IMAGE_READ_BASE64](null, "huge.png"),
      ).resolves.toBeNull();
      await expect(
        handlers[IPC_CHANNELS.VIDEO_READ_BASE64](null, "huge.mp4"),
      ).resolves.toBeNull();

      expect(readFileMock).not.toHaveBeenCalled();
      expect(consoleErrorSpy.mock.calls.join("\n")).toContain("huge.png");
      consoleErrorSpy.mockRestore();
    });

    it("keeps returning null for missing media", async () => {
      const { handlers, IPC_CHANNELS } = await setupImageIpc();
      accessMock.mockRejectedValue(new Error("ENOENT"));

      await expect(
        handlers[IPC_CHANNELS.IMAGE_READ_BASE64](null, "gone.png"),
      ).resolves.toBeNull();
      expect(statMock).not.toHaveBeenCalled();
    });
  });
});
