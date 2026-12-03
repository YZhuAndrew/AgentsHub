/**
 * @vitest-environment jsdom
 */
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// In-process Electron pipe: ipcMain.handle registrations are collected and
// ipcRenderer.invoke routes to them, so the preload promptApi talks to the
// production IPC handlers without an Electron runtime.
const electronPipe = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  return {
    handle: vi.fn((channel: string, fn: (...args: unknown[]) => unknown) => {
      handlers.set(channel, fn);
    }),
    invoke: vi.fn(async (channel: string, ...args: unknown[]) => {
      const handler = handlers.get(channel);
      if (!handler) {
        throw new Error(`No handler registered for ${channel}`);
      }
      return await handler(undefined, ...args);
    }),
  };
});
vi.mock("electron", () => ({
  ipcMain: { handle: electronPipe.handle },
  ipcRenderer: { invoke: electronPipe.invoke },
}));

import { closeDatabase, initDatabase } from "@agentshub/db";
import { configureRuntimePaths, FolderDB, PromptDB } from "@agentshub/core";
import { registerPromptIPC } from "../../src/main/ipc/prompt.ipc";
import { promptApi } from "../../src/preload/api/prompt";
import { QuickAddModal } from "../../src/renderer/components/prompt/QuickAddModal";
import { ToastProvider } from "../../src/renderer/components/ui/Toast";
import { usePromptStore } from "../../src/renderer/stores/prompt.store";
import { useSettingsStore } from "../../src/renderer/stores/settings.store";
import { renderWithI18n } from "../helpers/i18n";
import { installWindowMocks } from "../helpers/window";

const completion = vi.hoisted(() => vi.fn());
vi.mock("../../src/renderer/services/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/renderer/services/ai")>()),
  chatCompletion: (...args: unknown[]) => completion(...args),
}));

let tmpRoot: string;
let dbPath: string;

function registerDomain() {
  const db = initDatabase(dbPath);
  registerPromptIPC(new PromptDB(db), new FolderDB(db), db);
}

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <ToastProvider>
      <button onClick={() => setOpen(true)}>Open quick add</button>
      <QuickAddModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onCreate={usePromptStore.getState().createPrompt}
      />
    </ToastProvider>
  );
}

async function submit(content: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Paste your Prompt" }), {
    target: { value: content },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quick-add-persistence-"));
  dbPath = path.join(tmpRoot, "data", "prompthub.db");
  fs.mkdirSync(path.join(tmpRoot, "data"), { recursive: true });
  configureRuntimePaths({ userDataPath: tmpRoot });
  closeDatabase();
  registerDomain();
  installWindowMocks({ api: { prompt: promptApi } });
  usePromptStore.setState({ prompts: [], promptDetailCache: {} });
  useSettingsStore.setState({
    aiModels: [],
    scenarioModelDefaults: {},
    modelRouteDefaults: {},
    aiProvider: "openai",
    aiApiProtocol: "openai",
    aiApiKey: "fixture-key",
    aiApiUrl: "https://example.com/v1",
    aiModel: "fixture-model",
    syncProvider: "none",
  } as Partial<ReturnType<typeof useSettingsStore.getState>>);
  completion.mockReset();
});

afterEach(() => {
  cleanup();
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

afterAll(() => {
  vi.restoreAllMocks();
});

// AI responses and the Electron transport are replaced. Modal, renderer store,
// database service, preload API, registered IPC handlers and SQLite all run as
// production code.
it("persists concurrent quick additions, isolates failure, and retains results after database reopen", async () => {
  let finishFirst!: (value: { content: string }) => void;
  completion
    .mockReturnValueOnce(
      new Promise<{ content: string }>((resolve) => {
        finishFirst = resolve;
      }),
    )
    .mockResolvedValueOnce({
      content: '{"title":"Portrait result","tags":["portrait"]}',
    })
    .mockResolvedValueOnce({ content: "{}" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await renderWithI18n(<Harness />, { language: "en" });
  await submit("[主题]\nLandscape content");
  const [first] = await promptApi.getAll();
  expect(first).toMatchObject({
    title: "Landscape content",
    userPrompt: "[主题]\nLandscape content",
  });
  fireEvent.click(screen.getByText("Open quick add"));
  await submit("Portrait content");
  await waitFor(async () =>
    expect(
      (await promptApi.getAll()).find(
        (p) => p.userPrompt === "Portrait content",
      ),
    ).toMatchObject({ title: "Portrait result", tags: ["portrait"] }),
  );
  fireEvent.click(screen.getByText("Open quick add"));
  await submit("Failed analysis content");
  await screen.findByText(
    '"Failed analysis content" was saved, but AI analysis failed. You can edit its title and tags.',
  );
  await act(async () => {
    finishFirst({
      content: '{"title":"Landscape result","tags":["landscape"]}',
    });
  });
  await waitFor(async () =>
    expect(await promptApi.get(first.id)).toMatchObject({
      title: "Landscape result",
      tags: ["landscape"],
    }),
  );
  const saved = await promptApi.getAll();
  expect(saved).toHaveLength(3);
  expect(
    saved.find((p) => p.userPrompt === "Failed analysis content"),
  ).toMatchObject({ title: "Failed analysis content", tags: [] });
  cleanup();
  await runtimeReopen();
  const reopened = await promptApi.getAll();
  expect(reopened).toEqual(saved);
});

async function runtimeReopen() {
  closeDatabase();
  registerDomain();
  installWindowMocks({ api: { prompt: promptApi } });
  usePromptStore.setState({ prompts: [], promptDetailCache: {} });
}
