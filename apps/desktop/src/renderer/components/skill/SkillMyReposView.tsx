import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GithubIcon } from "lucide-react";

import { ConfirmDialog } from "../ui/ConfirmDialog";
import { SkillGithubRepoSources } from "./SkillGithubRepoSources";
import { SkillRepoPublishDialog } from "./SkillRepoPublishDialog";
import { SkillRepoSyncList } from "./SkillRepoSyncList";
import { SkillStoreSourceEditModal } from "./SkillStoreSourceEditModal";
import { useGithubRepoSources } from "./useGithubRepoSources";
import { useSkillStoreRemoteSync } from "./store-remote-sync";
import { useSkillStore } from "../../stores/skill.store";
import { normalizeSkillStoreSourceIdForRuntime } from "../../services/cloud-store";
import {
  listGitHubStoreSources,
  normalizeGitStoreSourceInput,
} from "../../services/skill-store-source";
import {
  groupSkillsByGithubSource,
} from "./skill-my-repos-view-model";

/**
 * Standalone "My GitHub repositories" view: repository management (moved out
 * of the Skill Store) plus per-repo installed-skill sync status and the
 * local → repository publish flow.
 */
export function SkillMyReposView() {
  const { t } = useTranslation();
  const skills = useSkillStore((state) => state.skills);
  const customStoreSources =
    useSkillStore((state) => state.customStoreSources) ?? [];
  const skillUpdateStatuses = useSkillStore(
    (state) => state.skillUpdateStatuses,
  );
  const repoPublishInFlight = useSkillStore(
    (state) => state.repoPublishInFlight,
  );
  const selectStoreSource = useSkillStore((state) => state.selectStoreSource);
  const setStoreView = useSkillStore((state) => state.setStoreView);
  const toggleCustomStoreSource = useSkillStore(
    (state) => state.toggleCustomStoreSource,
  );
  const removeCustomStoreSource = useSkillStore(
    (state) => state.removeCustomStoreSource,
  );

  const selectedStoreSourceId = useSkillStore((state) =>
    normalizeSkillStoreSourceIdForRuntime(
      state.selectedStoreSourceId ?? "official",
    ),
  );
  const { loadingSourceId, loadStoreSource, remoteStoreEntries } =
    useSkillStoreRemoteSync({
      eagerRemoteSources: "selected",
      selectedStoreSourceId,
      storeSearchQuery: "",
    });
  const {
    addGitHubRepo,
    addingRepo,
    checkRepoUpdates,
    checkingSourceId,
    refreshAllRepos,
    refreshingAll,
  } = useGithubRepoSources({ loadStoreSource, t });

  const [editingCustomSourceId, setEditingCustomSourceId] = useState<
    string | null
  >(null);
  const [pendingDeleteCustomSourceId, setPendingDeleteCustomSourceId] =
    useState<string | null>(null);
  const [publishSkillId, setPublishSkillId] = useState<string | null>(null);

  const githubSources = useMemo(
    () => listGitHubStoreSources(customStoreSources),
    [customStoreSources],
  );
  // Bootstrap only the user's own repos once per mount — never the whole
  // store catalog (that is the store view's job with auto-sync).
  const bootstrappedRef = useRef(false);
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    for (const source of githubSources) {
      if (source.enabled && !remoteStoreEntries[source.id]?.loadedAt) {
        void loadStoreSource(source.id, false);
      }
    }
  }, []);
  const groupedEntries = useMemo(
    () => groupSkillsByGithubSource(skills, customStoreSources),
    [customStoreSources, skills],
  );
  const groupedWithStatus = useMemo(
    () =>
      groupedEntries.map((group) => ({
        ...group,
        entries: group.entries.map((entry) => ({
          ...entry,
          status: skillUpdateStatuses[entry.skill.id]?.status ?? null,
        })),
      })),
    [groupedEntries, skillUpdateStatuses],
  );

  const publishSkill = publishSkillId
    ? (skills.find((skill) => skill.id === publishSkillId) ?? null)
    : null;
  const publishSkillIsConflict =
    publishSkillId != null &&
    skillUpdateStatuses[publishSkillId]?.status === "conflict";

  const editingSource =
    customStoreSources.find((source) => source.id === editingCustomSourceId) ??
    null;
  const pendingDeleteSource =
    customStoreSources.find(
      (source) => source.id === pendingDeleteCustomSourceId,
    ) ?? null;

  const browseInStore = (sourceId: string) => {
    setStoreView("store");
    selectStoreSource(sourceId);
  };

  const handleSaveSource = async (payload: {
    id: string;
    name: string;
    type: "marketplace-json" | "git-repo" | "local-dir";
    url: string;
    branch?: string;
    directory?: string;
  }) => {
    const trimmedName = payload.name.trim();
    const normalizedGitSource =
      payload.type === "git-repo"
        ? normalizeGitStoreSourceInput(
            payload.url.trim(),
            payload.branch,
            payload.directory,
          )
        : null;
    if (!trimmedName || !normalizedGitSource?.url) return;
    useSkillStore.setState((state) => ({
      customStoreSources: state.customStoreSources.map((source) =>
        source.id === payload.id
          ? {
              ...source,
              name: trimmedName,
              type: payload.type,
              url: normalizedGitSource.url,
              branch: normalizedGitSource.branch,
              directory: normalizedGitSource.directory,
            }
          : source,
      ),
    }));
    setEditingCustomSourceId(null);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto scrollbar-hide p-6">
        <div className="mx-auto max-w-4xl space-y-8">
          <header className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <GithubIcon aria-hidden="true" className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-foreground">
                {t("nav.myGithubRepos", "我的 GitHub 仓库")}
              </h1>
              <p className="text-xs text-muted-foreground">
                {t(
                  "skill.myReposViewHint",
                  "管理自有技能仓库：浏览安装、检查更新，并把本地修改同步回仓库。",
                )}
              </p>
            </div>
          </header>

          <SkillGithubRepoSources
            addingRepo={addingRepo}
            checkSourceSkillUpdates={checkRepoUpdates}
            checkingSourceId={checkingSourceId}
            customStoreSources={customStoreSources}
            loadStoreSource={loadStoreSource}
            loadingSourceId={loadingSourceId}
            onAddGitHubRepo={addGitHubRepo}
            onEditCustomStoreSource={setEditingCustomSourceId}
            onRequestDeleteCustomStoreSource={setPendingDeleteCustomSourceId}
            onRefreshAllRepos={refreshAllRepos}
            refreshingAll={refreshingAll}
            remoteStoreEntries={remoteStoreEntries}
            selectStoreSource={browseInStore}
            t={t}
            toggleCustomStoreSource={toggleCustomStoreSource}
          />

          <SkillRepoSyncList
            groupedEntries={groupedWithStatus}
            isInFlight={(skillId) => Boolean(repoPublishInFlight[skillId])}
            onBrowseSource={browseInStore}
            onPublish={setPublishSkillId}
          />
        </div>
      </div>

      <SkillStoreSourceEditModal
        isOpen={editingCustomSourceId !== null}
        onClose={() => setEditingCustomSourceId(null)}
        onDelete={setPendingDeleteCustomSourceId}
        onSave={handleSaveSource}
        onToggleEnabled={toggleCustomStoreSource}
        onRefresh={(sourceId) => void loadStoreSource(sourceId, true)}
        refreshingSourceId={loadingSourceId}
        source={editingSource}
      />
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteSource)}
        onClose={() => setPendingDeleteCustomSourceId(null)}
        onConfirm={() => {
          if (pendingDeleteSource) {
            removeCustomStoreSource(pendingDeleteSource.id);
          }
          setPendingDeleteCustomSourceId(null);
        }}
        title={t("skill.deleteStoreSourceTitle", "Delete custom store")}
        message={t("skill.deleteStoreSourceMessage", {
          name: pendingDeleteSource?.name ?? "",
          defaultValue:
            'Delete custom store "{{name}}"? Installed Skills will stay in My Skills, but this source and its cached store entries will be removed.',
        })}
        confirmText={t("common.delete", "删除")}
        cancelText={t("common.cancel", "取消")}
        variant="destructive"
      />
      {publishSkill ? (
        <SkillRepoPublishDialog
          skill={publishSkill}
          isConflict={publishSkillIsConflict}
          onClose={() => setPublishSkillId(null)}
        />
      ) : null}
    </div>
  );
}
