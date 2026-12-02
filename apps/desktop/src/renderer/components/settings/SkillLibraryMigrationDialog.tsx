import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2Icon,
  DatabaseIcon,
  FolderInputIcon,
  Loader2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";

import { useToast } from "../ui/Toast";

interface MigrationStatus {
  journalStatus: "in-progress" | "completed" | null;
  migrationState: string | null;
  libraryActive: boolean;
  canResume: boolean;
  pendingBundles: number;
  pendingBytes: number;
  roots: Array<{ id: string; name: string; path: string }>;
}

interface MigrationConflict {
  skillId: string;
  name: string;
  targetPath: string;
}

interface SkillLibraryMigrationDialogProps {
  onClose: () => void;
  /** Called after a successful migration so callers reload skills. */
  onMigrated: () => void | Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * One-time migration wizard (DES-DST-003): pick a target library root (or
 * add one in place), review the pending volume, run the migration and read
 * the result summary with the conflict list.
 * 一次性迁移向导（DES-DST-003）：选择目标技能库目录（或现场添加），确认
 * 待迁移体量，执行迁移并查看结果摘要与待比对清单。
 */
export function SkillLibraryMigrationDialog({
  onClose,
  onMigrated,
}: SkillLibraryMigrationDialogProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [status, setStatus] = useState<MigrationStatus | null>(null);
  const [selectedRootId, setSelectedRootId] = useState<string>("");
  const [newRootPath, setNewRootPath] = useState("");
  const [addingRoot, setAddingRoot] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{
    migrated: number;
    bound: number;
    conflicted: number;
    total: number;
    conflicts: MigrationConflict[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adoptingId, setAdoptingId] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const response = await window.api.skill.library.migrationStatus();
    // "detail"-in guards discriminate the payload unions without relying on
    // the ok literal, which this renderer type surface widens to boolean.
    // 用 "detail" in 守卫区分载荷；renderer 类型面上 ok 会拓宽为 boolean。
    if ("detail" in response) {
      setError(response.detail ?? t("skill.migrationStatusFailed", "无法读取迁移状态"));
      return;
    }
    if (response.status) {
      setStatus(response.status);
      setSelectedRootId((current) => {
        if (current) return current;
        const first = response.status?.roots[0];
        return first?.id ?? "";
      });
    }
  }, [t]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleAddRoot = async () => {
    const candidate = newRootPath.trim();
    if (!candidate || addingRoot) return;
    setAddingRoot(true);
    setError(null);
    try {
      const response = await window.api.skill.library.addRoot(candidate);
      if (!("detail" in response)) {
        setNewRootPath("");
        await loadStatus();
        showToast(t("skill.migrationAddRootSuccess", "目录已添加"), "success");
        return;
      }
      setError(response.detail ?? t("skill.migrationAddRootFailed", "目录添加失败"));
      setNewRootPath("");
      await loadStatus();
      showToast(
        t("skill.migrationAddRootSuccess", "目录已添加"),
        "success",
      );
    } finally {
      setAddingRoot(false);
    }
  };

  // 采纳冲突技能：复用应用内移动流程，把目录迁出暂存通道、进入迁移
  // 目标根。
  const handleAdopt = async (conflictSkillId: string, name: string) => {
    if (adoptingId) return;
    setAdoptingId(conflictSkillId);
    setError(null);
    try {
      const response = await window.api.skill.library.move({
        skillId: conflictSkillId,
        targetRootId: selectedRootId,
      });
      if ("detail" in response) {
        setError(response.detail ?? t("skill.migrationAdoptFailed", "采纳失败"));
        return;
      }
      showToast(
        t("skill.migrationAdoptSuccess", { name, defaultValue: `已采纳 {{name}}` }),
        "success",
      );
      setResult((current) =>
        current
          ? {
              ...current,
              conflicted: Math.max(0, current.conflicted - 1),
              conflicts: current.conflicts.filter(
                (conflict) => conflict.skillId !== conflictSkillId,
              ),
            }
          : current,
      );
      await onMigrated();
    } finally {
      setAdoptingId(null);
    }
  };

  const handleStart = async () => {
    if (!selectedRootId || running) return;
    setRunning(true);
    setError(null);
    try {
      const response = await window.api.skill.library.migrate(selectedRootId);
      if ("detail" in response || !response.result) {
        setError(
          "detail" in response
            ? response.detail ?? t("skill.migrationFailed", "迁移失败")
            : t("skill.migrationFailed", "迁移失败"),
        );
        return;
      }
      setResult({
        ...response.result,
        conflicts: response.result.conflicts ?? [],
      });
      showToast(
        t("skill.migrationDone", "迁移完成"),
        "success",
      );
      await onMigrated();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-border app-wallpaper-panel-strong shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <DatabaseIcon aria-hidden="true" className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">
              {t("skill.migrationTitle", "迁移到技能库")}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t("common.close", "关闭")}
            onClick={onClose}
            disabled={running}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <XIcon aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {result ? (
            <div
              data-testid="skill-migration-result"
              className="space-y-3 rounded-2xl border border-border app-wallpaper-surface p-4"
            >
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <CheckCircle2Icon
                  aria-hidden="true"
                  className="h-4 w-4 text-emerald-500"
                />
                {t("skill.migrationResultSummary", {
                  migrated: result.migrated,
                  bound: result.bound,
                  total: result.total,
                  defaultValue: `迁移完成：新迁入 {{migrated}}，绑定已有 {{bound}} / 共 {{total}} 个技能`,
                })}
              </div>
              {result.conflicted > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-300">
                    <TriangleAlertIcon aria-hidden="true" className="h-3.5 w-3.5" />
                    {t("skill.migrationConflicts", {
                      count: result.conflicted,
                      defaultValue: `{{count}} 个技能进入待比对清单`,
                    })}
                  </div>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {result.conflicts.map((conflict) => (
                      <li
                        key={conflict.skillId}
                        className="flex items-center justify-between gap-2"
                        data-testid={`migration-conflict-${conflict.skillId}`}
                      >
                        <span className="truncate">
                          {conflict.name} → {conflict.targetPath}
                        </span>
                        <button
                          type="button"
                          className="shrink-0 rounded-md border border-primary/30 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/5 disabled:opacity-50"
                          disabled={adoptingId !== null}
                          onClick={() =>
                            void handleAdopt(conflict.skillId, conflict.name)
                          }
                        >
                          {adoptingId === conflict.skillId
                            ? t("skill.migrationAdopting", "采纳中…")
                            : t("skill.migrationAdopt", "采纳到技能库")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {t(
                  "skill.migrationHint",
                  "迁移会把旧技能副本搬进你选择的技能库目录：原副本保留一份安全备份，技能内容不变。",
                )}
              </p>
              {status?.canResume ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-200">
                  {t(
                    "skill.migrationResumable",
                    "检测到未完成的迁移，重新开始将继续上次进度。",
                  )}
                </div>
              ) : null}
              <div className="rounded-2xl border border-border app-wallpaper-surface px-4 py-3 text-xs text-muted-foreground">
                {t("skill.migrationPendingStats", {
                  count: status?.pendingBundles ?? 0,
                  size:
                    status === null ? "…" : formatBytes(status.pendingBytes),
                  defaultValue: `待迁移 {{count}} 个技能副本，共 {{size}}`,
                })}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">
                  {t("skill.migrationChooseRoot", "选择目标技能库目录")}
                </div>
                {(status?.roots ?? []).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                    {t(
                      "skill.migrationNoRoots",
                      "还没有技能库目录，请在下方添加一个。",
                    )}
                  </div>
                ) : (
                  (status?.roots ?? []).map((root) => (
                    <label
                      key={root.id}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-border app-wallpaper-surface px-3 py-2 text-sm"
                    >
                      <input
                        type="radio"
                        name="skill-migration-root"
                        checked={selectedRootId === root.id}
                        onChange={() => setSelectedRootId(root.id)}
                        disabled={running}
                        className="accent-primary"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-foreground">
                          {root.name}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {root.path}
                        </span>
                      </span>
                    </label>
                  ))
                )}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">
                  {t("skill.migrationAddRootLabel", "或现场添加目录")}
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <FolderInputIcon
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <input
                      type="text"
                      value={newRootPath}
                      onChange={(event) => setNewRootPath(event.target.value)}
                      placeholder="/Users/you/Skills"
                      disabled={running || addingRoot}
                      className="w-full rounded-xl border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAddRoot()}
                    disabled={running || addingRoot || !newRootPath.trim()}
                    className="shrink-0 rounded-xl border border-border px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                  >
                    {addingRoot
                      ? t("skill.migrationAddingRoot", "添加中…")
                      : t("skill.migrationAddRoot", "添加")}
                  </button>
                </div>
              </div>
              {error ? (
                <p
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                >
                  {error}
                </p>
              ) : null}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
          >
            {result ? t("common.done", "完成") : t("common.cancel", "取消")}
          </button>
          {!result ? (
            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={running || !selectedRootId}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? (
                <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <DatabaseIcon aria-hidden="true" className="h-4 w-4" />
              )}
              {running
                ? t("skill.migrationRunning", "迁移中，请勿关闭应用…")
                : t("skill.migrationStart", "开始迁移")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
