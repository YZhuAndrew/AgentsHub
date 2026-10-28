import { useTranslation } from "react-i18next";
import { ExternalLinkIcon, UploadIcon } from "lucide-react";
import type { TFunction } from "i18next";

import type { SkillStoreSource } from "@agentshub/shared/types";

import type { MyRepoSkillEntry } from "./skill-my-repos-view-model";
import { isPublishEncouragedStatus } from "./skill-my-repos-view-model";

const STATUS_BADGE_CLASSES: Record<string, string> = {
  "local-modified": "bg-amber-500/10 text-amber-500",
  conflict: "bg-destructive/10 text-destructive",
  "update-available": "bg-primary/10 text-primary",
  "up-to-date": "bg-green-500/10 text-green-500",
  "source-unavailable": "bg-muted text-muted-foreground",
};

function statusBadgeClass(status: string | null): string {
  if (status && STATUS_BADGE_CLASSES[status]) {
    return STATUS_BADGE_CLASSES[status];
  }
  return "bg-muted text-muted-foreground";
}

function statusLabel(
  t: TFunction,
  status: string | null,
  linkedLocal: boolean,
): string {
  if (linkedLocal) {
    return t("skill.repoSyncLinkedLocal", "外部目录");
  }
  switch (status) {
    case "local-modified":
      return t("skill.repoSyncLocalModified", "本地有修改，可推送");
    case "conflict":
      return t("skill.repoSyncConflict", "本地与远程均有变更");
    case "update-available":
      return t("skill.repoSyncUpdateAvailable", "远程有更新");
    case "up-to-date":
      return t("skill.repoSyncUpToDate", "与远程一致");
    case "source-unavailable":
      return t("skill.repoSyncSourceUnavailable", "来源不可用");
    default:
      return t("skill.repoSyncUnchecked", "未检查");
  }
}

function RepoSkillRow({
  entry,
  isInFlight,
  onPublish,
  t,
}: {
  entry: MyRepoSkillEntry;
  isInFlight: boolean;
  onPublish: (skillId: string) => void;
  t: TFunction;
}) {
  const publishable = !entry.linkedLocal;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">
          {entry.skill.name}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {entry.skill.description || entry.skill.source_url}
        </p>
      </div>
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${statusBadgeClass(entry.status)}`}
      >
        {statusLabel(t, entry.status, entry.linkedLocal)}
      </span>
      {publishable ? (
        <button
          type="button"
          aria-label={t("skill.repoPublishAction", "同步到仓库")}
          title={t("skill.repoPublishAction", "同步到仓库")}
          disabled={isInFlight}
          onClick={() => onPublish(entry.skill.id)}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            isPublishEncouragedStatus(entry.status)
              ? "bg-primary text-white hover:opacity-90"
              : "border border-border text-muted-foreground hover:bg-accent hover:text-foreground"
          }`}
        >
          <UploadIcon aria-hidden="true" className="h-3.5 w-3.5" />
          {t("skill.repoPublishAction", "同步到仓库")}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Per-repository list of installed skills with their source sync status and
 * the local → repository publish entry point.
 */
export function SkillRepoSyncList({
  groupedEntries,
  isInFlight,
  onBrowseSource,
  onPublish,
}: {
  groupedEntries: Array<{
    source: SkillStoreSource;
    entries: MyRepoSkillEntry[];
  }>;
  isInFlight: (skillId: string) => boolean;
  onBrowseSource: (sourceId: string) => void;
  onPublish: (skillId: string) => void;
}) {
  const { t } = useTranslation();
  const sections = groupedEntries.filter(
    (group) => group.entries.length > 0,
  );
  if (sections.length === 0) {
    return null;
  }
  return (
    <div className="space-y-6">
      {sections.map(({ source, entries }) => (
        <section key={source.id} className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              {source.name}
              <span className="text-xs font-normal text-muted-foreground">
                {entries.length}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => onBrowseSource(source.id)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ExternalLinkIcon aria-hidden="true" className="h-3 w-3" />
              {t("skill.browseRepoSkills", "Browse skills")}
            </button>
          </div>
          <div className="grid gap-2">
            {entries.map((entry) => (
              <RepoSkillRow
                key={entry.skill.id}
                entry={entry}
                isInFlight={isInFlight(entry.skill.id)}
                onPublish={onPublish}
                t={t}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
