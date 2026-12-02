import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2Icon,
  LinkIcon,
  Loader2Icon,
  RefreshCwIcon,
  XCircleIcon,
  XIcon,
} from "lucide-react";
import type {
  Skill,
  SkillLibraryLinkRemoteItemResult,
} from "@agentshub/shared/types";

import { useToast } from "../ui/Toast";
import { linkRemoteErrorKey } from "./SkillLinkRemoteDialog";

interface SkillBatchLinkRemoteDialogProps {
  skills: Skill[];
  onClose: () => void;
  /** Called after any successful link so callers can refresh projections. */
  onLinked: () => void | Promise<void>;
}

/**
 * Batch link-remote runner for plain library directories that already carry
 * a recorded source URL: concurrency is bounded in the main process (2),
 * failures keep their per-item reason, and failed items can be retried.
 * This is never a migration completion condition (DES-SKL-012).
 * 面向已记录来源地址的普通库目录的批量关联执行器：并发在主进程受限（2），
 * 失败项保留逐项原因并可重试。绝不作为迁移完成条件（DES-SKL-012）。
 */
export function SkillBatchLinkRemoteDialog({
  skills,
  onClose,
  onLinked,
}: SkillBatchLinkRemoteDialogProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const candidates = useMemo(
    () =>
      skills.filter(
        (skill) =>
          Boolean(skill.library_root_id) &&
          Boolean(skill.repo_kind) &&
          skill.repo_kind !== "git" &&
          skill.library_state !== "missing" &&
          skill.library_state !== "unavailable" &&
          Boolean(skill.source_url?.trim()),
      ),
    [skills],
  );

  const [results, setResults] = useState<
    Record<string, SkillLibraryLinkRemoteItemResult>
  >({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [hasRun, setHasRun] = useState(false);

  const runBatch = async (targets: Skill[]) => {
    if (targets.length === 0) return;
    setPendingIds(new Set(targets.map((skill) => skill.id)));
    try {
      const response = await window.api.skill.library.linkRemoteBatch(
        targets.map((skill) => ({
          skillId: skill.id,
          url: skill.source_url!.trim(),
        })),
      );
      const nextResults = {
        ...results,
      };
      for (const item of response.results ?? []) {
        nextResults[item.skillId] = item;
      }
      setResults(nextResults);
      setHasRun(true);
      const succeeded = (response.results ?? []).filter(
        (item) => item.ok,
      ).length;
      if (succeeded > 0) {
        showToast(
          t("skill.batchLinkRemotePartial", {
            count: succeeded,
            defaultValue: `Linked ${succeeded} skill(s)`,
          }),
          succeeded === targets.length ? "success" : "warning",
        );
        await onLinked();
      }
    } catch (error) {
      showToast(
        `${t("skill.linkRemoteFailed", "Link failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    } finally {
      setPendingIds(new Set());
    }
  };

  const failedSkills = candidates.filter(
    (skill) => results[skill.id] && !results[skill.id].ok,
  );
  const succeededCount = candidates.filter(
    (skill) => results[skill.id]?.ok,
  ).length;
  const isRunning = pendingIds.size > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-border app-wallpaper-panel-strong shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <LinkIcon aria-hidden="true" className="h-5 w-5 text-primary" />
            <div>
              <h2 className="text-lg font-semibold">
                {t("skill.batchLinkRemoteTitle", "Link Remotes in Batch")}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("skill.batchLinkRemoteHint", {
                  count: candidates.length,
                  defaultValue: `${candidates.length} plain-folder skill(s) with a recorded source can be linked.`,
                })}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t("common.close", "Close")}
            onClick={onClose}
            disabled={isRunning}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <XIcon aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {candidates.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
              {t(
                "skill.batchLinkRemoteEmpty",
                "No plain-folder skills with a recorded source. Open a skill's detail page to link a remote manually.",
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {candidates.map((skill) => {
                const result = results[skill.id];
                const isPending = pendingIds.has(skill.id);
                return (
                  <li
                    key={skill.id}
                    data-testid={`batch-link-row-${skill.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-border app-wallpaper-surface px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {skill.name}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {skill.source_url}
                      </div>
                      {result && !result.ok ? (
                        <div className="mt-0.5 truncate text-[11px] text-destructive">
                          {t(
                            linkRemoteErrorKey(result.errorCode),
                            "Link failed",
                          )}
                        </div>
                      ) : null}
                    </div>
                    {isPending ? (
                      <Loader2Icon
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 animate-spin text-primary"
                      />
                    ) : result?.ok ? (
                      <CheckCircle2Icon
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-emerald-500"
                      />
                    ) : result ? (
                      <XCircleIcon
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-destructive"
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <span className="text-xs text-muted-foreground">
            {hasRun
              ? t("skill.batchLinkRemoteSummary", {
                  succeeded: succeededCount,
                  total: candidates.length,
                  defaultValue: `${succeededCount}/${candidates.length} linked`,
                })
              : ""}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isRunning}
              className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
            >
              {t("common.close", "Close")}
            </button>
            {failedSkills.length > 0 ? (
              <button
                type="button"
                onClick={() => void runBatch(failedSkills)}
                disabled={isRunning}
                className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
              >
                <RefreshCwIcon aria-hidden="true" className="h-4 w-4" />
                {t("skill.batchLinkRemoteRetry", {
                  count: failedSkills.length,
                  defaultValue: `Retry failed (${failedSkills.length})`,
                })}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void runBatch(candidates)}
              disabled={isRunning || candidates.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRunning ? (
                <Loader2Icon
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin"
                />
              ) : (
                <LinkIcon aria-hidden="true" className="h-4 w-4" />
              )}
              {isRunning
                ? t("skill.batchLinkRemoteRunning", "Linking…")
                : t("skill.batchLinkRemoteStart", {
                    count: candidates.length,
                    defaultValue: `Link all (${candidates.length})`,
                  })}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
