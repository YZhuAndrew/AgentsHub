import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CheckSquareIcon,
  Loader2Icon,
  MinusCircleIcon,
  RefreshCwIcon,
  ShieldQuestionIcon,
  SquareIcon,
  XCircleIcon,
  XIcon,
} from "lucide-react";
import type {
  SkillBatchUpdateItemStatus,
} from "../../stores/skill/skill-store-types";
import { useSkillStore } from "../../stores/skill.store";
import { useToast } from "../ui/Toast";
import {
  formatSourceUpdateProgressLabel,
  useSourceUpdateProgress,
} from "./useSourceUpdateProgress";

/** Statuses that place a skill on the batch update list. */
type BatchUpdateRowStatus = "update-available" | "conflict" | "local-modified";

interface BatchUpdateRow {
  skillId: string;
  skillName: string;
  currentVersion?: string;
  targetVersion?: string;
  status: BatchUpdateRowStatus;
}

/** Visible per-row run state while/after executing the batch. */
type RowRunStatus =
  | "pending"
  | "updating"
  | "updated"
  | "up-to-date"
  | "failed"
  | "needs-confirmation";

const CONFLICT_STATUSES: ReadonlySet<BatchUpdateRowStatus> = new Set([
  "conflict",
  "local-modified",
]);

function rowStatusFromItemStatus(
  status: SkillBatchUpdateItemStatus,
): RowRunStatus {
  if (status === "updated") return "updated";
  if (status === "up-to-date") return "up-to-date";
  if (
    status === "safety-review-required" ||
    status === "conflict" ||
    status === "local-modified" ||
    status === "linked-local-blocked"
  ) {
    return "needs-confirmation";
  }
  return "failed";
}

function isSuccessfulRunStatus(status: RowRunStatus): boolean {
  return status === "updated" || status === "up-to-date";
}

/** "vA → vB" when a real target version exists, else the single version. */
function formatRowVersionLabel(row: BatchUpdateRow): string | null {
  const current = row.currentVersion?.trim() || undefined;
  const target = row.targetVersion?.trim() || undefined;
  if (current && target && target !== current) {
    return `v${current} → v${target}`;
  }
  if (current) return `v${current}`;
  if (target) return `v${target}`;
  return null;
}

interface SkillBatchUpdateDialogProps {
  /** Skills pre-selected by the caller (e.g. the batch selection bar). */
  preselectedSkillIds?: string[];
  onClose: () => void;
}

export function SkillBatchUpdateDialog({
  preselectedSkillIds,
  onClose,
}: SkillBatchUpdateDialogProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const skills = useSkillStore((state) => state.skills);
  const skillUpdateStatuses = useSkillStore(
    (state) => state.skillUpdateStatuses,
  );
  const batchUpdateSelectedSkills = useSkillStore(
    (state) => state.batchUpdateSelectedSkills,
  );
  const progress = useSourceUpdateProgress();

  const [phase, setPhase] = useState<"list" | "updating" | "result">("list");
  const [overwriteLocalChanges, setOverwriteLocalChanges] = useState(false);
  const [runProgress, setRunProgress] = useState<{
    index: number;
    total: number;
    skillId: string;
    skillName?: string;
  } | null>(null);
  const [itemStatuses, setItemStatuses] = useState<
    Record<string, RowRunStatus>
  >({});
  const [itemReasons, setItemReasons] = useState<Record<string, string>>({});
  const [hasRun, setHasRun] = useState(false);
  const updateInFlightRef = useRef(false);

  const rows = useMemo<BatchUpdateRow[]>(() => {
    const skillNameById = new Map(skills.map((skill) => [skill.id, skill]));
    const listable: BatchUpdateRowStatus[] = [
      "update-available",
      "conflict",
      "local-modified",
    ];
    return Object.entries(skillUpdateStatuses)
      .filter(([, check]) =>
        listable.includes(check.status as BatchUpdateRowStatus),
      )
      .map(([skillId, check]) => {
        const skill = skillNameById.get(skillId);
        const targetVersion =
          check.registrySkill?.version === "source"
            ? undefined
            : check.registrySkill?.version;
        return {
          skillId,
          skillName: skill?.name ?? check.installedSkill?.name ?? skillId,
          currentVersion: skill?.version ?? check.installedSkill?.version,
          targetVersion,
          status: check.status as BatchUpdateRowStatus,
        };
      });
  }, [skillUpdateStatuses, skills]);

  const isRowSelectable = (row: BatchUpdateRow): boolean =>
    row.status === "update-available" ||
    (overwriteLocalChanges && CONFLICT_STATUSES.has(row.status));

  const selectableRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          row.status === "update-available" ||
          (overwriteLocalChanges && CONFLICT_STATUSES.has(row.status)),
      ),
    [rows, overwriteLocalChanges],
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (preselectedSkillIds !== undefined) {
      // Explicit preselect: honor it exactly, even when empty.
      const preselect = new Set(preselectedSkillIds);
      return new Set(
        rows
          .filter((row) => preselect.has(row.skillId) && isRowSelectable(row))
          .map((row) => row.skillId),
      );
    }
    return new Set(
      rows
        .filter((row) => row.status === "update-available")
        .map((row) => row.skillId),
    );
  });

  const toggleRow = (skillId: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(skillId)) next.delete(skillId);
      else next.add(skillId);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (selectableRows.every((row) => selectedIds.has(row.skillId))) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(selectableRows.map((row) => row.skillId)));
  };

  const selectedCount = selectedIds.size;
  const conflictRowCount = rows.filter((row) =>
    CONFLICT_STATUSES.has(row.status),
  ).length;

  const rowRunStatus = (row: BatchUpdateRow): RowRunStatus => {
    if (!hasRun) return "pending";
    return itemStatuses[row.skillId] ?? "pending";
  };

  const handleUpdate = async () => {
    const orderedIds = rows
      .filter((row) => selectedIds.has(row.skillId))
      .map((row) => row.skillId);
    if (
      orderedIds.length === 0 ||
      updateInFlightRef.current ||
      phase === "updating"
    ) {
      return;
    }
    updateInFlightRef.current = true;
    setHasRun(false);
    setItemStatuses({});
    setItemReasons({});
    setRunProgress(null);
    setPhase("updating");
    try {
      const summary = await batchUpdateSelectedSkills(orderedIds, {
        overwriteLocalChanges: overwriteLocalChanges || undefined,
        onProgress: (item) => {
          setRunProgress(item);
          progress.beginRequest(item.requestId);
        },
      });
      const nextStatuses: Record<string, RowRunStatus> = {};
      const nextReasons: Record<string, string> = {};
      for (const item of summary.itemResults) {
        nextStatuses[item.skillId] = rowStatusFromItemStatus(item.status);
        if (item.reason) nextReasons[item.skillId] = item.reason;
      }
      setItemStatuses(nextStatuses);
      setItemReasons(nextReasons);
      setHasRun(true);
      setPhase("result");

      const allSucceeded = summary.itemResults.every((item) =>
        isSuccessfulRunStatus(rowStatusFromItemStatus(item.status)),
      );
      const updatedCount = summary.itemResults.filter(
        (item) => item.status === "updated",
      ).length;
      const needsConfirmationCount = summary.itemResults.filter(
        (item) => rowStatusFromItemStatus(item.status) === "needs-confirmation",
      ).length;

      if (updatedCount > 0) {
        showToast(
          t("skill.batchUpdateSuccessToast", {
            count: updatedCount,
            defaultValue: `Updated ${updatedCount} skill(s)`,
          }),
          allSucceeded ? "success" : "warning",
        );
      }
      if (needsConfirmationCount > 0) {
        showToast(
          t("skill.batchUpdateNeedsConfirmationToast", {
            count: needsConfirmationCount,
            defaultValue: `${needsConfirmationCount} skill(s) need individual confirmation; open the skill detail page to review them.`,
          }),
          "warning",
        );
      }
      if (!allSucceeded) {
        const failedItems = summary.itemResults.filter(
          (item) => rowStatusFromItemStatus(item.status) === "failed",
        );
        if (failedItems.length > 0) {
          const preview = failedItems
            .slice(0, 2)
            .map(
              (item) =>
                `${item.skillName ?? item.skillId}${
                  item.reason ? `: ${item.reason}` : ""
                }`,
            )
            .join(", ");
          showToast(
            t("skill.batchUpdateFailedToast", {
              count: failedItems.length,
              preview,
              defaultValue: `${failedItems.length} skill(s) failed to update: ${preview}`,
            }),
            "error",
          );
        }
      }
      if (allSucceeded) {
        onClose();
      }
    } catch (error) {
      console.error("Failed to batch update skills:", error);
      setHasRun(true);
      setPhase("result");
      showToast(
        `${t("skill.updateFailed", "Update failed")}: ${String(error)}`,
        "error",
      );
    } finally {
      progress.endRequest();
      updateInFlightRef.current = false;
      setRunProgress(null);
    }
  };

  const isUpdating = phase === "updating";
  const showResultPanel = phase === "result";
  const allSelected =
    selectableRows.length > 0 &&
    selectableRows.every((row) => selectedIds.has(row.skillId));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-border app-wallpaper-panel-strong shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <RefreshCwIcon aria-hidden="true" className="h-5 w-5 text-primary" />
              <h2 className="text-lg font-semibold">
                {t("skill.batchUpdateTitle", "Update Skills")}
              </h2>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("skill.batchUpdateHint", {
                count: rows.length,
                defaultValue: `${rows.length} skill(s) have updates available.`,
              })}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("common.close", "Close")}
            onClick={onClose}
            disabled={isUpdating}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <XIcon aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {rows.length === 0 && !hasRun ? (
            <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
              <div className="text-sm font-medium text-foreground">
                {t("skill.updatesEmpty", "No updates available")}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {t(
                  "skill.updatesEmptyHint",
                  "Run \"Check all updates\" to look for newer versions.",
                )}
              </div>
            </div>
          ) : (
            <section className="rounded-2xl border border-border bg-background/60 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  {showResultPanel
                    ? t("skill.batchUpdateResultTitle", "Update Results")
                    : t("skill.updatesListTitle", "Skills With Updates")}
                </h3>
                {!showResultPanel ? (
                  <button
                    type="button"
                    onClick={handleToggleAll}
                    disabled={isUpdating || selectableRows.length === 0}
                    className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    {allSelected
                      ? t("skill.deselectAll", "Deselect All")
                      : t("skill.selectAll", "Select All")}
                  </button>
                ) : null}
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {rows.map((row) => {
                  const selectable = isRowSelectable(row);
                  const isSelected = selectedIds.has(row.skillId);
                  const runStatus = rowRunStatus(row);
                  const reason = itemReasons[row.skillId];
                  return (
                    <button
                      key={row.skillId}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={isUpdating || !selectable}
                      onClick={() => toggleRow(row.skillId)}
                      data-testid={`batch-update-row-${row.skillId}`}
                      className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all ${
                        runStatus === "updated"
                          ? "border-emerald-500/30 bg-emerald-500/5"
                          : runStatus === "failed"
                            ? "border-destructive/30 bg-destructive/5"
                            : isSelected
                              ? "border-primary/40 bg-primary/5 shadow-sm shadow-primary/10"
                              : "border-border app-wallpaper-surface hover:border-primary/25"
                      } ${isUpdating || !selectable ? "cursor-default opacity-80" : ""}`}
                    >
                      {showResultPanel ? (
                        <RowResultIcon status={runStatus} />
                      ) : runStatus === "updating" ? (
                        <Loader2Icon
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 animate-spin text-primary"
                        />
                      ) : selectable ? (
                        isSelected ? (
                          <CheckSquareIcon
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-primary"
                          />
                        ) : (
                          <SquareIcon
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-muted-foreground"
                          />
                        )
                      ) : (
                        <MinusCircleIcon
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {row.skillName}
                          </span>
                          {CONFLICT_STATUSES.has(row.status) &&
                          !overwriteLocalChanges &&
                          !showResultPanel ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              <ShieldQuestionIcon
                                aria-hidden="true"
                                className="h-3 w-3"
                              />
                              {t(
                                "skill.updateNeedsConfirmation",
                                "Needs individual confirmation",
                              )}
                            </span>
                          ) : null}
                          {runStatus === "failed" && reason ? (
                            <span className="truncate text-[11px] text-destructive">
                              {reason}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {formatRowVersionLabel(row)}
                        </div>
                      </div>
                      <RowStatusLabel status={runStatus} t={t} />
                    </button>
                  );
                })}
              </div>

              {conflictRowCount > 0 && !showResultPanel ? (
                <label className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  <input
                    type="checkbox"
                    checked={overwriteLocalChanges}
                    onChange={(event) =>
                      setOverwriteLocalChanges(event.target.checked)
                    }
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  {t(
                    "skill.overwriteLocalChanges",
                    "Overwrite local modifications (conflicting skills become selectable)",
                  )}
                </label>
              ) : null}

              {showResultPanel ? (
                <div className="mt-3 rounded-xl border border-border app-wallpaper-surface px-3 py-2 text-xs text-muted-foreground">
                  {t(
                    "skill.batchUpdateResultHint",
                    "Items marked \"needs individual confirmation\" were not updated. Open each skill's detail page and use \"Check Updates\" to review and apply those updates.",
                  )}
                </div>
              ) : null}

              {runProgress ? (
                <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <RefreshCwIcon
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin text-primary"
                    />
                    {t("skill.updatingProgress", {
                      current: runProgress.index + 1,
                      total: runProgress.total,
                      defaultValue: `Updating ${runProgress.index + 1}/${runProgress.total}...`,
                    })}
                  </div>
                  <div className="mt-1 truncate text-xs text-muted-foreground">
                    {runProgress.skillName ?? runProgress.skillId}
                    {progress.progress
                      ? ` · ${formatSourceUpdateProgressLabel(progress.progress, t)}`
                      : null}
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-primary/10">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{
                        width: `${Math.max(
                          6,
                          Math.round(
                            ((runProgress.index + 1) / runProgress.total) * 100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </section>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
          {showResultPanel ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90"
            >
              {t("common.done", "Done")}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isUpdating}
                className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
              >
                {t("common.cancel", "Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleUpdate()}
                disabled={isUpdating || selectedCount === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isUpdating ? (
                  <>
                    <Loader2Icon
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin"
                    />
                    {t("skill.updating", "Updating…")}
                  </>
                ) : (
                  <>
                    <RefreshCwIcon aria-hidden="true" className="h-4 w-4" />
                    {t("skill.updateSelectedCount", {
                      count: selectedCount,
                      defaultValue: `Update selected (${selectedCount})`,
                    })}
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function RowResultIcon({ status }: { status: RowRunStatus }) {
  switch (status) {
    case "updated":
      return (
        <CheckCircle2Icon
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-emerald-500"
        />
      );
    case "up-to-date":
      return (
        <CheckCircle2Icon
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-muted-foreground"
        />
      );
    case "failed":
      return (
        <XCircleIcon
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-destructive"
        />
      );
    case "needs-confirmation":
      return (
        <AlertTriangleIcon
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-amber-500"
        />
      );
    default:
      return (
        <Loader2Icon
          aria-hidden="true"
          className="h-4 w-4 shrink-0 animate-spin text-primary"
        />
      );
  }
}

function RowStatusLabel({
  status,
  t,
}: {
  status: RowRunStatus;
  t: TFunction;
}) {
  if (status === "pending" || status === "updating") return null;
  const [key, fallback] =
    status === "updated"
      ? ["skill.updateItemUpdated", "Updated"]
      : status === "up-to-date"
        ? ["skill.updateItemUpToDate", "Already up to date"]
        : status === "failed"
          ? ["skill.updateItemFailed", "Failed"]
          : ["skill.updateItemNeedsConfirmation", "Needs confirmation"];
  return (
    <span className="ml-3 shrink-0 text-[11px] font-medium text-muted-foreground">
      {t(key, fallback)}
    </span>
  );
}
