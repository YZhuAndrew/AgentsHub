import { useCallback, useState } from "react";
import type { TFunction } from "i18next";

import {
  listGitHubStoreSources,
} from "../../services/skill-store-source";
import { useSkillStore } from "../../stores/skill.store";
import { useToast } from "../ui/Toast";
import type {
  GitHubRepoAddInput,
  SourceUpdateSummary,
} from "./SkillGithubRepoSources";

/**
 * Orchestration for the "My GitHub repositories" panel: adding a repository
 * as a custom git-repo source, refreshing every enabled GitHub source, and
 * running a source-scoped update check. Store writes go through the existing
 * skill store actions; toasts report the outcome.
 */
export function useGithubRepoSources(options: {
  loadStoreSource: (sourceId: string, forceRefresh?: boolean) => Promise<void>;
  t: TFunction;
}) {
  const { loadStoreSource, t } = options;
  const { showToast } = useToast();
  const [addingRepo, setAddingRepo] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [checkingSourceId, setCheckingSourceId] = useState<string | null>(null);

  const addGitHubRepo = useCallback(
    async (input: GitHubRepoAddInput): Promise<string | null> => {
      setAddingRepo(true);
      try {
        const createdId = useSkillStore
          .getState()
          .addCustomStoreSource(input.name, input.url, "git-repo", {
            branch: input.branch,
            directory: input.directory,
            selectAfterAdd: false,
          });
        if (createdId !== null) {
          await loadStoreSource(createdId, true);
          showToast(t("skill.storeSourceAdded", "Source added"), "success");
        }
        return createdId;
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : t("skill.storeSourceInvalidUrl", "Invalid store URL format"),
          "error",
        );
        return null;
      } finally {
        setAddingRepo(false);
      }
    },
    [loadStoreSource, showToast, t],
  );

  const checkRepoUpdates = useCallback(
    async (sourceId: string): Promise<SourceUpdateSummary> => {
      const emptySummary: SourceUpdateSummary = {
        checked: 0,
        updated: 0,
        upToDate: 0,
        failed: 0,
      };
      setCheckingSourceId(sourceId);
      try {
        const summary =
          await useSkillStore.getState().checkSourceSkillUpdates(sourceId);
        if (summary.checked === 0) {
          showToast(
            t(
              "skill.repoCheckNoSkills",
              "No installed skills from this repository",
            ),
            "info",
          );
        } else {
          showToast(
            t(
              "skill.repoCheckSummary",
              "Checked {{checked}} skills: {{updated}} updates, {{upToDate}} up to date, {{failed}} failed",
              summary,
            ),
            summary.updated > 0 ? "success" : "info",
          );
        }
        return summary;
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : t("skill.repoCheckFailed", "Update check failed"),
          "error",
        );
        return emptySummary;
      } finally {
        setCheckingSourceId(null);
      }
    },
    [showToast, t],
  );

  const refreshAllRepos = useCallback(async (): Promise<void> => {
    const enabledSources = listGitHubStoreSources(
      useSkillStore.getState().customStoreSources,
    ).filter((source) => source.enabled);
    setRefreshingAll(true);
    let refreshed = 0;
    try {
      for (const source of enabledSources) {
        await loadStoreSource(source.id, true);
        refreshed += 1;
      }
    } finally {
      setRefreshingAll(false);
    }
    if (refreshed > 0) {
      showToast(
        t("skill.reposRefreshed", "Refreshed {{count}} repositories", {
          count: refreshed,
        }),
        "success",
      );
    }
  }, [loadStoreSource, showToast, t]);

  return {
    addGitHubRepo,
    addingRepo,
    checkRepoUpdates,
    checkingSourceId,
    refreshAllRepos,
    refreshingAll,
  };
}
