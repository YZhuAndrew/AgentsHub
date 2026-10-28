import type { TFunction } from "i18next";
import { XIcon } from "lucide-react";

export interface SkillScanBatchAction {
  id: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  variant?: "default" | "primary" | "destructive";
}

interface SkillScanBatchBarProps {
  selectedCount: number;
  visibleCount: number;
  busy: boolean;
  actions: SkillScanBatchAction[];
  onSelectAll: () => void;
  onClearSelection: () => void;
  t: TFunction;
}

const ACTION_VARIANT_CLASSES: Record<
  NonNullable<SkillScanBatchAction["variant"]>,
  string
> = {
  default:
    "border border-border bg-background text-foreground hover:bg-accent disabled:opacity-60",
  primary:
    "bg-primary text-white hover:bg-primary/90 disabled:opacity-60",
  destructive:
    "border border-destructive/20 bg-destructive/5 text-destructive hover:bg-destructive/10 disabled:opacity-60",
};

/**
 * Shared batch selection toolbar for the project and agent scanned skill
 * lists. Purely presentational: eligible actions and their busy/disabled
 * state are decided by the owning view.
 */
export function SkillScanBatchBar({
  selectedCount,
  visibleCount,
  busy,
  actions,
  onSelectAll,
  onClearSelection,
  t,
}: SkillScanBatchBarProps) {
  if (selectedCount === 0) {
    return null;
  }

  return (
    <div
      data-testid="skill-scan-batch-bar"
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2"
    >
      <span className="text-sm font-medium text-foreground">
        {t(
          "skill.scanBatchSelectedCount",
          `已选 ${selectedCount} 项`,
          { count: selectedCount },
        )}
      </span>
      <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          data-testid="skill-scan-batch-select-all"
          onClick={onSelectAll}
          className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
        >
          {t("skill.scanBatchSelectAll", "全选")}
          {visibleCount > selectedCount ? ` (${visibleCount})` : ""}
        </button>
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            data-testid={`skill-scan-batch-${action.id}`}
            onClick={action.onClick}
            disabled={busy || action.disabled === true}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${
              ACTION_VARIANT_CLASSES[action.variant ?? "default"]
            }`}
          >
            {action.label}
          </button>
        ))}
        <button
          type="button"
          aria-label={t("skill.scanBatchClearSelection", "清除选择")}
          title={t("skill.scanBatchClearSelection", "清除选择")}
          data-testid="skill-scan-batch-clear"
          onClick={onClearSelection}
          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <XIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
