import { useMemo, useState } from "react";
import type { TFunction } from "i18next";
import type { Skill } from "@agentshub/shared/types";
import type { RegistrySkillUpdateCheck } from "../../services/skill-store-update";
import type { SelectOption } from "../ui/Select";
import { useSkillStore } from "../../stores/skill.store";
import { useToast } from "../ui/Toast";

/** Skill check statuses the batch update dialog can act on. */
const BATCH_UPDATE_LISTABLE_STATUSES = new Set([
  "update-available",
  "conflict",
  "local-modified",
]);

/**
 * Derives author-filter options from the visible skills, provides the
 * "check all updates" handler, and owns the batch update dialog state
 * (open/close, preselection, listable count). Extracted from SkillManager
 * to keep that orchestrator under the file-size budget.
 */
export function useSkillManagerBulkActions({
  baseFilteredSkills,
  selectedSkills,
  skillUpdateStatuses,
  t,
}: {
  baseFilteredSkills: Skill[];
  selectedSkills: Skill[];
  skillUpdateStatuses: Record<string, RegistrySkillUpdateCheck>;
  t: TFunction;
}) {
  const checkAllSkillUpdates = useSkillStore(
    (state) => state.checkAllSkillUpdates,
  );
  const { showToast } = useToast();

  const [showBatchUpdateDialog, setShowBatchUpdateDialog] = useState(false);
  const [batchUpdatePreselect, setBatchUpdatePreselect] = useState<
    string[] | undefined
  >(undefined);

  const openUpdatesDialog = (preselect?: string[]) => {
    setBatchUpdatePreselect(preselect);
    setShowBatchUpdateDialog(true);
  };

  const closeUpdatesDialog = () => {
    setShowBatchUpdateDialog(false);
    setBatchUpdatePreselect(undefined);
  };

  /** Opens the dialog preselecting selected skills with a known update. */
  const openUpdatesDialogForSelection = () => {
    openUpdatesDialog(
      selectedSkills
        .filter((skill) =>
          BATCH_UPDATE_LISTABLE_STATUSES.has(
            skillUpdateStatuses[skill.id]?.status ?? "",
          ),
        )
        .map((skill) => skill.id),
    );
  };

  const authorFilterOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    for (const skill of baseFilteredSkills) {
      const author = skill.author?.trim();
      if (!author) continue;
      counts.set(author, (counts.get(author) ?? 0) + 1);
    }
    const entries = Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    return [
      {
        value: "all",
        label: (
          <span className="flex w-full items-center justify-between gap-2">
            <span>{t("skill.authorFilterAll", "All Authors")}</span>
            <span className="text-xs text-muted-foreground">
              {baseFilteredSkills.length}
            </span>
          </span>
        ),
        labelText: t("skill.authorFilterAll", "All Authors"),
      },
      ...entries.map(([author, count]) => ({
        value: author,
        label: (
          <span className="flex w-full items-center justify-between gap-2">
            <span className="truncate">{author}</span>
            <span className="text-xs text-muted-foreground">{count}</span>
          </span>
        ),
        labelText: author,
      })),
    ];
  }, [baseFilteredSkills, t]);

  /** Count of skills the batch update dialog can act on. */
  const batchUpdateListableCount = useMemo(
    () =>
      Object.values(skillUpdateStatuses).filter((check) =>
        BATCH_UPDATE_LISTABLE_STATUSES.has(check.status),
      ).length,
    [skillUpdateStatuses],
  );

  /** Per-skill completion progress of the running bulk update check. */
  const [checkProgress, setCheckProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const handleCheckAllUpdates = async () => {
    setCheckProgress(null);
    try {
      const summary = await checkAllSkillUpdates((done, total) =>
        setCheckProgress({ done, total }),
      );
      showToast(
        t(
          "skill.checkAllUpdatesSummary",
          "Checked {{checked}}: {{updated}} with updates, {{upToDate}} up-to-date, {{failed}} failed.",
          {
            checked: summary.checked,
            updated: summary.updated,
            upToDate: summary.upToDate,
            failed: summary.failed,
          },
        ),
        summary.failed > 0 ? "error" : "success",
      );
      // Surface the actionable result instead of leaving the user to hunt for
      // badges; the dialog itself shows an empty state when opened manually.
      if (summary.updated > 0) {
        openUpdatesDialog();
      }
    } finally {
      setCheckProgress(null);
    }
  };

  return {
    authorFilterOptions,
    handleCheckAllUpdates,
    checkProgress,
    batchUpdateListableCount,
    showBatchUpdateDialog,
    batchUpdatePreselect,
    openUpdatesDialog,
    openUpdatesDialogForSelection,
    closeUpdatesDialog,
  };
}
