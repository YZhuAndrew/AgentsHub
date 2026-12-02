import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CloudDownloadIcon,
  Loader2Icon,
  RotateCwIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { useToast } from "../ui/Toast";

interface SkillRecloneDialogProps {
  skill: Skill;
  onClose: () => void;
  /** Called after a successful re-clone so callers reload skills. */
  onRecloned: () => void | Promise<void>;
}

interface RootOption {
  id: string;
  name: string;
  path: string;
}

const ERROR_KEYS: Record<string, [string, string]> = {
  "target-conflict": [
    "skill.recloneTargetConflict",
    "目标位置已有同名目录，未做任何改动。",
  ],
  "clone-failed": [
    "skill.recloneCloneFailed",
    "克隆失败，请检查网络与来源仓库后重试。",
  ],
  "not-clonable": [
    "skill.recloneNotClonable",
    "该技能没有可克隆的 git 来源。",
  ],
  "not-found": ["skill.recloneNotFound", "该技能记录不存在或已失效。"],
};

/**
 * "Re-clone" dialog (DES-SKL-016): a restored/missing library skill picks a
 * target library root; cloning never overwrites existing directories.
 * "重新克隆"对话框（DES-SKL-016）：恢复/缺失的库技能选择目标技能库目录；
 * 克隆过程绝不覆盖已有目录。
 */
export function SkillRecloneDialog({
  skill,
  onClose,
  onRecloned,
}: SkillRecloneDialogProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [roots, setRoots] = useState<RootOption[]>([]);
  const [selectedRootId, setSelectedRootId] = useState("");
  const [running, setRunning] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const response = await window.api.skill.library.migrationStatus();
      if ("status" in response && response.status) {
        setRoots(response.status.roots);
        setSelectedRootId((current) => {
          if (current) return current;
          return response.status?.roots[0]?.id ?? "";
        });
      }
    })();
  }, []);

  const handleReclone = async () => {
    if (!selectedRootId || running) return;
    setRunning(true);
    setErrorCode(null);
    try {
      const response = await window.api.skill.library.reclone({
        skillId: skill.id,
        targetRootId: selectedRootId,
      });
      if ("result" in response && response.result) {
        showToast(t("skill.recloneDone", "重新克隆完成"), "success");
        await onRecloned();
        onClose();
        return;
      }
      if ("errorCode" in response) {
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
            <CloudDownloadIcon
              aria-hidden="true"
              className="h-5 w-5 text-primary"
            />
            <h2 className="text-lg font-semibold">
              {t("skill.recloneTitle", "重新克隆 {{name}}", { name: skill.name })}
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
          <p className="text-sm text-muted-foreground">
            {t(
              "skill.recloneDescription",
              "该技能的目录当前缺失。选择一个技能库目录，应用会从记录的来源仓库重新克隆；已有同名目录不会被覆盖。",
            )}
          </p>

          <div className="space-y-2" data-testid="skill-reclone-roots">
            {roots.map((root) => (
              <label
                key={root.id}
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-border app-wallpaper-surface px-3 py-2 text-sm"
              >
                <input
                  type="radio"
                  name={`skill-reclone-root-${skill.id}`}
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
                {t("skill.recloneNoRoots", "没有可用的技能库目录。")}
              </div>
            ) : null}
          </div>

          {errorEntry ? (
            <p
              role="alert"
              data-testid="skill-reclone-error"
              className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              <TriangleAlertIcon aria-hidden="true" className="h-3.5 w-3.5" />
              {t(errorEntry[0], errorEntry[1])}
            </p>
          ) : (
            errorCode && (
              <p
                role="alert"
                data-testid="skill-reclone-error"
                className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
              >
                <TriangleAlertIcon aria-hidden="true" className="h-3.5 w-3.5" />
                {t("skill.recloneFailed", "重新克隆未完成（{{code}}）。", {
                  code: errorCode,
                })}
              </p>
            )
          )}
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
            onClick={() => void handleReclone()}
            disabled={running || !selectedRootId}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {running ? (
              <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCwIcon aria-hidden="true" className="h-4 w-4" />
            )}
            {running
              ? t("skill.recloneCloning", "克隆中…")
              : t("skill.recloneConfirm", "克隆")}
          </button>
        </div>
      </div>
    </div>
  );
}
