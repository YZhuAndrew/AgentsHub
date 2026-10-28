import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { SkillStoreSource } from "@agentshub/shared/types";

import { renderWithI18n } from "../../helpers/i18n";
import {
  SkillGithubRepoSources,
  type GitHubRepoAddInput,
  type SkillGithubRepoSourcesProps,
  type SourceUpdateSummary,
} from "../../../src/renderer/components/skill/SkillGithubRepoSources";

function makeSource(
  overrides: Partial<SkillStoreSource> & Pick<SkillStoreSource, "id" | "url">,
): SkillStoreSource {
  return {
    name: overrides.id,
    type: "git-repo",
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

const emptySummary: SourceUpdateSummary = {
  checked: 0,
  updated: 0,
  upToDate: 0,
  failed: 0,
};

function makeProps(
  overrides: Partial<SkillGithubRepoSourcesProps> = {},
): SkillGithubRepoSourcesProps {
  return {
    addingRepo: false,
    checkSourceSkillUpdates: vi.fn(async () => emptySummary),
    checkingSourceId: null,
    customStoreSources: [],
    loadStoreSource: vi.fn(async () => {}),
    loadingSourceId: null,
    onAddGitHubRepo: vi.fn(async (_input: GitHubRepoAddInput) => "custom_1"),
    onEditCustomStoreSource: vi.fn(),
    onRequestDeleteCustomStoreSource: vi.fn(),
    onRefreshAllRepos: vi.fn(async () => {}),
    refreshingAll: false,
    remoteStoreEntries: {},
    selectStoreSource: vi.fn(),
    toggleCustomStoreSource: vi.fn(),
    ...overrides,
  };
}

/** Stub t that returns the inline fallback so tests stay decoupled from en.json. */
function stubT(_key: string, fallback?: string): string {
  return fallback ?? _key;
}

async function renderPanel(props: SkillGithubRepoSourcesProps) {
  return renderWithI18n(
    <SkillGithubRepoSources {...props} t={stubT as never} />,
  );
}

describe("SkillGithubRepoSources", () => {
  it("shows the empty state when no GitHub sources exist", async () => {
    await renderPanel(makeProps());
    expect(
      screen.getByText("No GitHub repositories added yet"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Add your own GitHub repository to browse and install its skills.",
      ),
    ).toBeInTheDocument();
  });

  it("parses the URL, suggests owner/repo, and adds with optional fields", async () => {
    const onAddGitHubRepo = vi.fn(async () => "custom_1");
    const props = makeProps({ onAddGitHubRepo });
    await renderPanel(props);

    fireEvent.change(screen.getByLabelText(/Repository URL/), {
      target: {
        value: "https://github.com/openai/skills/tree/main/skills/.curated",
      },
    });
    // Suggested display name appears from the parsed URL.
    expect(screen.getByText(/openai\/skills/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Branch and directory (optional)"));
    fireEvent.change(screen.getByLabelText(/Branch/), {
      target: { value: "main" },
    });
    fireEvent.change(screen.getByLabelText(/Directory/), {
      target: { value: "skills/.curated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));

    await waitFor(() => {
      expect(onAddGitHubRepo).toHaveBeenCalledWith({
        name: "openai/skills",
        url: "https://github.com/openai/skills",
        branch: "main",
        directory: "skills/.curated",
      });
    });
  });

  it("lets the user override the suggested name", async () => {
    const onAddGitHubRepo = vi.fn(async () => "custom_1");
    const props = makeProps({ onAddGitHubRepo });
    await renderPanel(props);

    fireEvent.change(screen.getByLabelText(/Repository URL/), {
      target: { value: "https://github.com/o/r" },
    });
    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "My Skills" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));

    await waitFor(() => {
      expect(onAddGitHubRepo).toHaveBeenCalledWith({
        name: "My Skills",
        url: "https://github.com/o/r",
        branch: undefined,
        directory: undefined,
      });
    });
  });

  it("rejects non-GitHub URLs with a visible error", async () => {
    const onAddGitHubRepo = vi.fn(async () => "custom_1");
    const props = makeProps({ onAddGitHubRepo });
    await renderPanel(props);

    fireEvent.change(screen.getByLabelText(/Repository URL/), {
      target: { value: "https://gitea.example.com/o/r" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));

    expect(
      await screen.findByText("Enter a valid GitHub repository URL"),
    ).toBeInTheDocument();
    expect(onAddGitHubRepo).not.toHaveBeenCalled();
  });

  it("renders repo cards with sync state and wires card actions", async () => {
    const props = makeProps({
      customStoreSources: [
        makeSource({ id: "repo-1", name: "o/r", url: "https://github.com/o/r" }),
      ],
      remoteStoreEntries: {
        "repo-1": {
          loadedAt: 1700000000000,
          error: "boom",
          skills: [{ slug: "a" }, { slug: "b" }],
        },
      },
      loadingSourceId: "repo-1",
    });
    await renderPanel(props);

    expect(screen.getByText("o/r")).toBeInTheDocument();
    expect(screen.getByText("https://github.com/o/r")).toBeInTheDocument();
    expect(screen.getByText("2 skills")).toBeInTheDocument();
    expect(screen.getByText("Sync failed")).toBeInTheDocument();
    expect(screen.getByText(/boom/)).toBeInTheDocument();
    expect(screen.getByText(/Last synced/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Browse skills" }));
    expect(props.selectStoreSource).toHaveBeenCalledWith("repo-1");

    fireEvent.click(screen.getByRole("button", { name: "Check updates" }));
    expect(props.checkSourceSkillUpdates).toHaveBeenCalledWith("repo-1");

    fireEvent.click(screen.getByRole("button", { name: "Edit source" }));
    expect(props.onEditCustomStoreSource).toHaveBeenCalledWith("repo-1");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(props.onRequestDeleteCustomStoreSource).toHaveBeenCalledWith("repo-1");

    fireEvent.click(screen.getByRole("button", { name: "Disable" }));
    expect(props.toggleCustomStoreSource).toHaveBeenCalledWith("repo-1");
  });

  it("shows the disabled badge and enables the enable action", async () => {
    const props = makeProps({
      customStoreSources: [
        makeSource({
          id: "repo-1",
          name: "o/r",
          url: "https://github.com/o/r",
          enabled: false,
        }),
      ],
    });
    await renderPanel(props);

    expect(screen.getByText("Disabled")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enable" }));
    expect(props.toggleCustomStoreSource).toHaveBeenCalledWith("repo-1");
  });

  it("wires the refresh-all action", async () => {
    const props = makeProps({
      customStoreSources: [
        makeSource({ id: "repo-1", url: "https://github.com/o/r" }),
      ],
    });
    await renderPanel(props);

    fireEvent.click(screen.getByRole("button", { name: "Refresh all" }));
    expect(props.onRefreshAllRepos).toHaveBeenCalledTimes(1);
  });

  it("disables the refresh-all and check actions while busy", async () => {
    const props = makeProps({
      customStoreSources: [
        makeSource({ id: "repo-1", url: "https://github.com/o/r" }),
      ],
      refreshingAll: true,
      checkingSourceId: "repo-1",
    });
    await renderPanel(props);

    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
  });
});
