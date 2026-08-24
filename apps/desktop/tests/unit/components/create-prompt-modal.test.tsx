import type { FormEvent } from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Prompt } from "@prompthub/shared/types";
import { CreatePromptModal } from "../../../src/renderer/components/prompt/CreatePromptModal";
import { ToastProvider } from "../../../src/renderer/components/ui/Toast";
import { useFolderStore } from "../../../src/renderer/stores/folder.store";
import { usePromptStore } from "../../../src/renderer/stores/prompt.store";
import { useSettingsStore } from "../../../src/renderer/stores/settings.store";
import { renderWithI18n } from "../../helpers/i18n";
import { installWindowMocks } from "../../helpers/window";

interface RenderOptions {
  onCreate?: (data: unknown) => Promise<Prompt | null> | Prompt | null;
  onClose?: () => void;
}

function resetStores() {
  installWindowMocks();
  useFolderStore.setState({
    folders: [],
    selectedFolderId: null,
    expandedIds: new Set(),
    unlockedFolderIds: new Set(),
  } as Partial<ReturnType<typeof useFolderStore.getState>>);
  usePromptStore.setState({
    prompts: [],
    selectedId: null,
    selectedIds: [],
  } as Partial<ReturnType<typeof usePromptStore.getState>>);
  useSettingsStore.setState({
    promptTagCatalog: [],
    sourceHistory: [],
  } as Partial<ReturnType<typeof useSettingsStore.getState>>);
}

async function renderCreatePromptModal(options: RenderOptions = {}) {
  resetStores();

  await renderWithI18n(
    <ToastProvider>
      <CreatePromptModal
        isOpen
        onClose={options.onClose ?? vi.fn()}
        onCreate={
          options.onCreate ??
          (vi.fn() as unknown as NonNullable<RenderOptions["onCreate"]>)
        }
      />
    </ToastProvider>,
    { language: "en" },
  );
}

async function renderCreatePromptModalInForm(onSubmit: (event: FormEvent<HTMLFormElement>) => void) {
  resetStores();

  await renderWithI18n(
    <ToastProvider>
      <form onSubmit={onSubmit}>
        <CreatePromptModal isOpen onClose={vi.fn()} onCreate={vi.fn()} />
      </form>
    </ToastProvider>,
    { language: "en" },
  );
}

function expectButtonIconsHidden(button: HTMLElement) {
  for (const icon of button.querySelectorAll("svg")) {
    expect(
      icon.getAttribute("aria-hidden") === "true" ||
        Boolean(icon.closest("[aria-hidden='true']")),
    ).toBe(true);
  }
}

describe("CreatePromptModal", () => {
  it("exposes core prompt fields and type selection state", async () => {
    await renderCreatePromptModal();

    expect(screen.getByRole("textbox", { name: /Title/ }))
      .toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /User Prompt/ }))
      .toBeInTheDocument();

    const textType = screen.getByRole("button", { name: "Text" });
    const imageType = screen.getByRole("button", { name: "Image" });

    expect(textType).toHaveAttribute("aria-pressed", "true");
    expect(imageType).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(imageType);

    expect(textType).toHaveAttribute("aria-pressed", "false");
    expect(imageType).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps prompt creation actions non-submit with decorative icons hidden", async () => {
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });

    await renderCreatePromptModalInForm(onSubmit);

    fireEvent.click(screen.getByRole("button", { name: /More Settings/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add by URL" }));

    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveAttribute("type", "button");
      expectButtonIconsHidden(button);
    }

    fireEvent.click(screen.getByRole("button", { name: "Image" }));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  async function fillRequiredFields() {
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), {
      target: { value: "Draft title" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /User Prompt/ }), {
      target: { value: "Draft body" },
    });
  }

  it("keeps the form content and stays open when creation fails", async () => {
    const onClose = vi.fn();
    const onCreate = vi.fn().mockResolvedValue(null);
    await renderCreatePromptModal({ onCreate, onClose });

    await fillRequiredFields();
    const createButton = screen.getByRole("button", { name: "Create" });
    fireEvent.click(createButton);

    // Wait for the save round-trip to finish (button leaves its saving state).
    await waitFor(() => expect(createButton).toBeEnabled());

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: /Title/ })).toHaveValue(
      "Draft title",
    );
    expect(screen.getByRole("textbox", { name: /User Prompt/ })).toHaveValue(
      "Draft body",
    );
  });

  it("shows the failure reason as a toast when creation rejects", async () => {
    const onClose = vi.fn();
    const onCreate = vi
      .fn()
      .mockRejectedValue(new Error("canonical graph boom"));
    await renderCreatePromptModal({ onCreate, onClose });

    await fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByText(/Failed to create prompt: canonical graph boom/),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: /Title/ })).toHaveValue(
      "Draft title",
    );
  });

  it("clears the form and closes only after a successful creation", async () => {
    const onClose = vi.fn();
    const createdPrompt = {
      id: "prompt-1",
      title: "Draft title",
    } as unknown as Prompt;
    const onCreate = vi.fn().mockResolvedValue(createdPrompt);
    await renderCreatePromptModal({ onCreate, onClose });

    await fillRequiredFields();
    const createButton = screen.getByRole("button", { name: "Create" });
    fireEvent.click(createButton);

    // Success closes the dialog and clears the form; wait on the close call
    // because clearing required fields disables the button again.
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("textbox", { name: /Title/ })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: /User Prompt/ })).toHaveValue(
      "",
    );
  });
});
