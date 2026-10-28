import { useMemo, useState } from "react";
import type { TFunction } from "i18next";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  GithubIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  PowerIcon,
  RefreshCwIcon,
  TrashIcon,
} from "lucide-react";
import type { SkillStoreSource } from "@agentshub/shared/types";

import {
  deriveGitHubRepoMeta,
  listGitHubStoreSources,
} from "../../services/skill-store-source";
import { getRemoteStoreSkillCount } from "../../services/remote-store-entry";

/** Aggregate result of a scoped update check for one repository source. */
export interface SourceUpdateSummary {
  checked: number;
  updated: number;
  upToDate: number;
  failed: number;
}

/** Payload handed to the parent when the user adds a GitHub repository. */
export interface GitHubRepoAddInput {
  name: string;
  url: string;
  branch?: string;
  directory?: string;
}

/** The slice of a remote store entry the repo cards render. */
export interface GitHubRepoStoreEntryLike {
  loadedAt?: number;
  error?: string | null;
  skills?: unknown;
}

export interface SkillGithubRepoSourcesProps {
  addingRepo: boolean;
  checkSourceSkillUpdates: (sourceId: string) => Promise<SourceUpdateSummary>;
  checkingSourceId: string | null;
  customStoreSources: SkillStoreSource[];
  loadStoreSource: (sourceId: string, forceRefresh?: boolean) => Promise<void>;
  loadingSourceId: string | null;
  onAddGitHubRepo: (input: GitHubRepoAddInput) => Promise<string | null>;
  onEditCustomStoreSource: (id: string) => void;
  onRequestDeleteCustomStoreSource: (id: string) => void;
  onRefreshAllRepos: () => Promise<void>;
  refreshingAll: boolean;
  remoteStoreEntries: Record<string, GitHubRepoStoreEntryLike>;
  selectStoreSource: (id: string) => void;
  t: TFunction;
  toggleCustomStoreSource: (id: string) => void;
}

function GitHubRepoCard({
  checkSourceSkillUpdates,
  checkingSourceId,
  entry,
  isLoading,
  loadStoreSource,
  onEditCustomStoreSource,
  onRequestDeleteCustomStoreSource,
  selectStoreSource,
  source,
  t,
  toggleCustomStoreSource,
}: {
  checkSourceSkillUpdates: (sourceId: string) => Promise<SourceUpdateSummary>;
  checkingSourceId: string | null;
  entry: GitHubRepoStoreEntryLike | undefined;
  isLoading: boolean;
  loadStoreSource: (sourceId: string, forceRefresh?: boolean) => Promise<void>;
  onEditCustomStoreSource: (id: string) => void;
  onRequestDeleteCustomStoreSource: (id: string) => void;
  selectStoreSource: (id: string) => void;
  source: SkillStoreSource;
  t: TFunction;
  toggleCustomStoreSource: (id: string) => void;
}) {
  const count = getRemoteStoreSkillCount(entry);
  const isChecking = checkingSourceId === source.id;
  return (
    <div className="app-wallpaper-panel flex items-start gap-4 rounded-2xl border border-border p-4">
      <button
        type="button"
        aria-label={t("skill.browseRepoSkills", "Browse skills")}
        title={t("skill.browseRepoSkills", "Browse skills")}
        onClick={() => selectStoreSource(source.id)}
        className="flex min-w-0 flex-1 items-start gap-4 text-left"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <GithubIcon aria-hidden="true" className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold text-foreground">
              {source.name}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                source.enabled
                  ? "bg-green-500/10 text-green-500"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {source.enabled
                ? t("common.enabled", "Enabled")
                : t("common.disabled", "Disabled")}
            </span>
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
              {count} {t("skill.skillsCount", "skills")}
            </span>
            {entry?.error ? (
              <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                {t("skill.repoSyncFailed", "Sync failed")}
              </span>
            ) : null}
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {source.url}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-muted-foreground/80">
            <span>
              {t("skill.branchLabel", "Branch")}: {source.branch || "default"}
            </span>
            {source.directory ? (
              <span>
                {t("skill.directoryLabel", "Directory")}: {source.directory}
              </span>
            ) : null}
            {typeof entry?.loadedAt === "number" && entry.loadedAt > 0 ? (
              <span>
                {t("skill.lastSyncedAt", "Last synced")}:{" "}
                {new Date(entry.loadedAt).toLocaleString()}
              </span>
            ) : null}
          </div>
          {entry?.error ? (
            <p
              className="mt-1 truncate text-[11px] text-destructive/80"
              title={entry.error}
            >
              {entry.error}
            </p>
          ) : null}
        </div>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={
            isChecking
              ? t("skill.checkingRepoUpdates", "Checking…")
              : t("skill.checkRepoUpdates", "Check updates")
          }
          title={t("skill.checkRepoUpdates", "Check updates")}
          disabled={isChecking}
          onClick={() => {
            void checkSourceSkillUpdates(source.id);
          }}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
        >
          <RefreshCwIcon
            aria-hidden="true"
            className={`h-4 w-4 ${isChecking ? "animate-spin" : ""}`}
          />
        </button>
        <button
          type="button"
          aria-label={t("common.refresh", "Refresh")}
          title={t("common.refresh", "Refresh")}
          disabled={isLoading}
          onClick={() => {
            void loadStoreSource(source.id, true);
          }}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
        >
          <Loader2Icon
            aria-hidden="true"
            className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
          />
        </button>
        <button
          type="button"
          aria-label={
            source.enabled
              ? t("common.disable", "Disable")
              : t("common.enable", "Enable")
          }
          title={
            source.enabled
              ? t("common.disable", "Disable")
              : t("common.enable", "Enable")
          }
          onClick={() => toggleCustomStoreSource(source.id)}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <PowerIcon aria-hidden="true" className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={t("skill.editStoreSource", "Edit source")}
          title={t("skill.editStoreSource", "Edit source")}
          onClick={() => onEditCustomStoreSource(source.id)}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <PencilIcon aria-hidden="true" className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={t("common.delete", "Delete")}
          title={t("common.delete", "Delete")}
          onClick={() => onRequestDeleteCustomStoreSource(source.id)}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
        >
          <TrashIcon aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function SkillGithubRepoSources({
  addingRepo,
  checkSourceSkillUpdates,
  checkingSourceId,
  customStoreSources,
  loadStoreSource,
  loadingSourceId,
  onAddGitHubRepo,
  onEditCustomStoreSource,
  onRequestDeleteCustomStoreSource,
  onRefreshAllRepos,
  refreshingAll,
  remoteStoreEntries,
  selectStoreSource,
  t,
  toggleCustomStoreSource,
}: SkillGithubRepoSourcesProps) {
  const [repoUrl, setRepoUrl] = useState("");
  const [repoName, setRepoName] = useState("");
  const [repoBranch, setRepoBranch] = useState("");
  const [repoDirectory, setRepoDirectory] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const githubSources = useMemo(
    () => listGitHubStoreSources(customStoreSources),
    [customStoreSources],
  );
  const parsedMeta = useMemo(() => {
    try {
      return deriveGitHubRepoMeta(repoUrl);
    } catch {
      return null;
    }
  }, [repoUrl]);
  const canAddRepo = !addingRepo && repoUrl.trim().length > 0;

  const handleAddRepo = () => {
    if (!parsedMeta) {
      setFormError(
        t("skill.invalidGithubRepoUrl", "Enter a valid GitHub repository URL"),
      );
      return;
    }
    setFormError(null);
    void onAddGitHubRepo({
      name: repoName.trim() || parsedMeta.displayName,
      url: parsedMeta.repositoryUrl,
      branch: repoBranch.trim() || parsedMeta.branch || undefined,
      directory: repoDirectory.trim() || parsedMeta.directory || undefined,
    }).then((newId) => {
      if (newId !== null) {
        setRepoUrl("");
        setRepoName("");
        setRepoBranch("");
        setRepoDirectory("");
        setShowAdvanced(false);
        setFormError(null);
      }
    });
  };

  return (
    <section
      className="space-y-4"
      aria-label={t("skill.myGithubRepos", "My GitHub repositories")}
    >
      <div className="app-wallpaper-surface space-y-3 rounded-2xl border border-border p-4">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[1.6fr_1fr_auto]">
          <input
            type="text"
            value={repoUrl}
            onChange={(event) => {
              setRepoUrl(event.target.value);
              setFormError(null);
            }}
            aria-label={t("skill.githubRepoUrlLabel", "Repository URL")}
            placeholder={t(
              "skill.githubRepoUrlPlaceholder",
              "https://github.com/owner/repo",
            )}
            className="px-3 py-2 text-sm bg-accent/50 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50"
          />
          <input
            type="text"
            value={repoName}
            onChange={(event) => setRepoName(event.target.value)}
            aria-label={t("skill.githubRepoNameLabel", "Name")}
            placeholder={
              parsedMeta?.displayName ?? t("skill.githubRepoNameLabel", "Name")
            }
            className="px-3 py-2 text-sm bg-accent/50 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50"
          />
          <button
            type="button"
            disabled={!canAddRepo}
            onClick={handleAddRepo}
            className="flex items-center justify-center gap-2 px-4 py-2 text-sm rounded-lg bg-primary text-white hover:opacity-90 transition-opacity disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:opacity-50"
          >
            {addingRepo ? (
              <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <PlusIcon aria-hidden="true" className="h-4 w-4" />
            )}
            {t("skill.addGithubRepo", "Add repository")}
          </button>
        </div>
        {parsedMeta ? (
          <p className="text-xs text-muted-foreground">
            {parsedMeta.displayName}
            {parsedMeta.branch ? ` · ${parsedMeta.branch}` : ""}
            {parsedMeta.directory ? ` · ${parsedMeta.directory}` : ""}
          </p>
        ) : null}
        {formError ? <p className="text-xs text-destructive">{formError}</p> : null}
        <div>
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {showAdvanced ? (
              <ChevronUpIcon aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <ChevronDownIcon aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {t("skill.githubRepoAdvanced", "Branch and directory (optional)")}
          </button>
          {showAdvanced ? (
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
              <input
                type="text"
                value={repoBranch}
                onChange={(event) => setRepoBranch(event.target.value)}
                aria-label={t("skill.branchLabel", "Branch")}
                placeholder={t(
                  "skill.storeBranchPlaceholder",
                  "Branch (optional, default branch if empty)",
                )}
                className="px-3 py-2 text-sm bg-accent/50 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50"
              />
              <input
                type="text"
                value={repoDirectory}
                onChange={(event) => setRepoDirectory(event.target.value)}
                aria-label={t("skill.directoryLabel", "Directory")}
                placeholder={t(
                  "skill.storeDirectoryPlaceholder",
                  "Directory (optional, e.g. skills/.curated)",
                )}
                className="px-3 py-2 text-sm bg-accent/50 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50"
              />
            </div>
          ) : null}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          {t(
            "skill.githubRepoAddHint",
            "Every SKILL.md folder in the repository is discovered as an installable skill. Configured GitHub tokens are used for private repositories.",
          )}
        </p>
      </div>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">
          {t("skill.myGithubRepos", "My GitHub repositories")}
          {githubSources.length > 0 ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {githubSources.length}
            </span>
          ) : null}
        </h3>
        <button
          type="button"
          disabled={refreshingAll || githubSources.length === 0}
          onClick={() => {
            void onRefreshAllRepos();
          }}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
        >
          <RefreshCwIcon
            aria-hidden="true"
            className={`h-3.5 w-3.5 ${refreshingAll ? "animate-spin" : ""}`}
          />
          {refreshingAll
            ? t("skill.refreshingAllRepos", "Refreshing…")
            : t("skill.refreshAllRepos", "Refresh all")}
        </button>
      </div>

      {githubSources.length === 0 ? (
        <div className="app-wallpaper-panel rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground">
          <GithubIcon
            aria-hidden="true"
            className="mx-auto mb-3 h-10 w-10 opacity-30"
          />
          <h4 className="mb-1 text-base font-semibold text-foreground">
            {t("skill.myGithubReposEmpty", "No GitHub repositories added yet")}
          </h4>
          <p className="text-sm">
            {t(
              "skill.myGithubReposEmptyHint",
              "Add your own GitHub repository to browse and install its skills.",
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {githubSources.map((source) => (
            <GitHubRepoCard
              key={source.id}
              source={source}
              entry={remoteStoreEntries[source.id]}
              isLoading={loadingSourceId === source.id}
              checkingSourceId={checkingSourceId}
              checkSourceSkillUpdates={checkSourceSkillUpdates}
              loadStoreSource={loadStoreSource}
              selectStoreSource={selectStoreSource}
              toggleCustomStoreSource={toggleCustomStoreSource}
              onEditCustomStoreSource={onEditCustomStoreSource}
              onRequestDeleteCustomStoreSource={
                onRequestDeleteCustomStoreSource
              }
              t={t}
            />
          ))}
        </div>
      )}
    </section>
  );
}
