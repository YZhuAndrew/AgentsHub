import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRightLeftIcon,
  CheckCircle2Icon,
  Loader2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { useToast } from "../ui/Toast";

interface SkillMoveDialogProps {
  skill: Skill;
  onClose: () => void;
  /** Called after a successful move so callers reload skills. */
  onMoved: () => void | Promise<void>;
}

interface MoveStatus {
  roots: Array<{ id: string; name: string; path: string }>;
}

interface MovePreview {
  unitPath: string;
  targetPath: string;
  affectedSkillIds: string[];
  affectedSkillNames: string[];
}

interface MoveOutcome {
  status: string;
  targetPath: string;
  affectedSkillIds: string[];
}

const ERROR_KEYS: Record<string, [string, string]> = {
  TARGET_CONFLICT: [
    "skill.moveTargetConflict",
    "目标位置已有同名目录，两个目录均未改动。",
  ],
  BUSY: ["skill.moveBusy", "该仓库有进行中的操作，请稍后再试。"],
  INVALID_TARGET: ["skill.moveInvalidTarget", "目标位置非法。"],
  COPY_FAILED: ["skill.moveCopyFailed", "跨盘复制失败，原目录完整保留。"],
  VERIFY_FAILED: ["skill.moveVerifyFailed", "副本校验失败，原目录完整保留。"],
};

/**
 * "Move to…" dialog (DES-SKL-019): pick the target library root, review
 * the move unit and affected skills before confirming, and read the
 * structured failure reasons afterwards.
 * "移动到…"对话框（DES-SKL-019）：选择目标技能库目录，确认前展示移动
 * 单元与受影响技能，失败时给出对应原因。
 */
export function SkillMoveDialog({
  skill,
  onClose,
  onMoved,
}: SkillMoveDialogProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [roots, setRoots] = useState<MoveStatus["roots"]>([]);
  const [selectedRootId, setSelectedRootId] = useState("");
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<MoveOutcome | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const loadRoots = useCallback(async () => {
    const response = await window.api.skill.library.migrationStatus();
    if ("status" in response && response.status) {
      setRoots(response.status.roots);
      setSelectedRootId((current) => {
        if (current) return current;
        const other = response.status?.roots.find(
          (root) => !skill.library_path?.startsWith(root.path),
        );
        return other?.id ?? "";
      });
    }
  }, [skill]);

  useEffect(() => {
    void loadRoots();
  }, [loadRoots]);

  // Preview on every target selection so the user always confirms with the
  // affected list in front of them.
  // 每次选择目标都预览：确认时受影响清单始终在眼前。
  useEffect(() => {
    if (!selectedRootId) {
      setPreview(null);
      return;
    }
    void (async () => {
      const response = await window.api.skill.library.previewMove({
        skillId: skill.id,
        targetRootId: selectedRootId,
      });
      if ("preview" in response && response.preview) {
        setPreview(response.preview);
        setErrorCode(null);
      } else if ("detail" in response) {
        setErrorCode(response.errorCode);
        setPreview(null);
      }
    })();
  }, [selectedRootId, skill.id]);

  const handleMove = async () => {
    if (!selectedRootId || running) return;
    setRunning(true);
    setErrorCode(null);
    try {
      const response = await window.api.skill.library.move({
        skillId: skill.id,
        targetRootId: selectedRootId,
      });
      if ("result" in response && response.result) {
        if (response.result.status === "moved") {
          showToast(t("skill.moveDone", "移动完成"), "success");
          await onMoved();
          onClose();
          return;
        }
        setOutcome(response.result);
      } else if ("errorCode" in response) {
        setErrorCode(response.errorCode);
      }
    } finally {
      setRunning(false);
    }
  };

  const errorEntry = errorCode ? (ERROR_KEYS[errorCode] ?? null) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-border app-wallpaper-panel-strong shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <ArrowRightLeftIcon
              aria-hidden="true"
              className="h-5 w-5 text-primary"
            />
            <h2 className="text-lg font-semibold">
              {t("skill.moveTitle", "移动到…", { name: skill.name })}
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

        <div className="space-y-4 px-6 py-5">
          <div className="space-y-2">
            {(roots ?? []).map((root) => (
              <label
                key={root.id}
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-border app-wallpaper-surface px-3 py-2 text-sm"
              >
                <input
                  type="radio"
                  name={`skill-move-root-${skill.id}`}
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
            ))}
            {roots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                {t("skill.moveNoRoots", "没有其他技能库目录可移动。")}
              </div>
            ) : null}
          </div>

          {errorEntry ? (
            <p
              role="alert"
              data-testid="skill-move-error"
              className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              <TriangleAlertIcon aria-hidden="true" className="h-3.5 w-3.5" />
              {t(errorEntry[0], errorEntry[1])}
            </p>
          ) : null}

          {preview && !errorEntry ? (
            <div className="space-y-2 rounded-2xl border border-border app-wallpaper-surface px-4 py-3 text-xs">
              <div className="text-muted-foreground">
                {t("skill.moveUnitLabel", "移动单元")}
                <span className="ml-2 text-foreground">{preview.unitPath}</span>
              </div>
              <div className="text-muted-foreground">
                {t("skill.moveTargetLabel", "目标位置")}
                <span className="ml-2 text-foreground">{preview.targetPath}</span>
              </div>
              <div className="text-muted-foreground">
                {t("skill.moveAffectedLabel", {
                  count: preview.affectedSkillNames.length,
                  defaultValue: "受影响技能（{{count}}）",
                })}
                <ul className="mt-1 space-y-0.5" data-testid="skill-move-affected">
                  {preview.affectedSkillNames.map((name) => (
                    <li key={name} className="text-foreground">
                      {name}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {outcome && outcome.status !== "moved" ? (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-200">
              {t("skill.movePartial", "移动未完成（{{status}}），原目录未改动。", {
                status: outcome.status,
              })}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
          >
            {t("common.cancel", "取消")}
          </button>
          <button
            type="button"
            onClick={() => void handleMove()}
            disabled={running || !selectedRootId || !preview}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {running ? (
              <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2Icon aria-hidden="true" className="h-4 w-4" />
            )}
            {running
              ? t("skill.moveMoving", "移动中，请勿关闭应用…")
              : t("skill.moveConfirm", "移动")}
          </button>
        </div>
      </div>
    </div>
  );
}
