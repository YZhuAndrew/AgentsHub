import type { TFunction } from "i18next";

export type SkillScanListFilter = "all" | "managed" | "unmanaged" | "copy" | "symlink";

export interface SkillScanFilterStats {
  total: number;
  managed: number;
  unmanaged: number;
  copy: number;
  symlink: number;
}

interface SkillScanFilterBarProps {
  stats: SkillScanFilterStats;
  value: SkillScanListFilter;
  onChange: (filter: SkillScanListFilter) => void;
  testIdPrefix: string;
  t: TFunction;
}

function getScanFilterButtonClass(
  isActive: boolean,
  tone: "default" | "managed" | "unmanaged",
): string {
  if (tone === "managed") {
    return isActive
      ? "rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-700 shadow-sm dark:text-emerald-300"
      : "rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:text-emerald-300";
  }
  if (tone === "unmanaged") {
    return isActive
      ? "rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-700 shadow-sm dark:text-amber-300"
      : "rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 font-medium text-amber-700 transition-colors hover:bg-amber-500/15 dark:text-amber-300";
  }
  return isActive
    ? "rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 font-medium text-primary shadow-sm"
    : "rounded-full border border-border bg-background/60 px-2.5 py-1 text-muted-foreground transition-colors hover:border-primary/30 hover:text-primary";
}

/**
 * Shared status filter pills for the project and agent scanned skill lists.
 * Count semantics mirror the card badges: managed/unmanaged split by library
 * match, copy/symlink counted only for non-external installs.
 */
export function SkillScanFilterBar({
  stats,
  value,
  onChange,
  testIdPrefix,
  t,
}: SkillScanFilterBarProps) {
  const buttons: Array<{
    key: SkillScanListFilter;
    tone: "default" | "managed" | "unmanaged";
    label: string;
  }> = [
    {
      key: "all",
      tone: "default",
      label: t("skill.agentStatsTotal", {
        count: stats.total,
        defaultValue: `${stats.total} skills`,
      }),
    },
    {
      key: "managed",
      tone: "managed",
      label: t("skill.agentStatsManaged", {
        count: stats.managed,
        defaultValue: `${stats.managed} managed`,
      }),
    },
    {
      key: "unmanaged",
      tone: "unmanaged",
      label: t("skill.agentStatsUnmanaged", {
        count: stats.unmanaged,
        defaultValue: `${stats.unmanaged} unmanaged`,
      }),
    },
    {
      key: "copy",
      tone: "default",
      label: t("skill.agentStatsCopy", {
        count: stats.copy,
        defaultValue: `${stats.copy} copy`,
      }),
    },
    {
      key: "symlink",
      tone: "default",
      label: t("skill.agentStatsSymlink", {
        count: stats.symlink,
        defaultValue: `${stats.symlink} symlink`,
      }),
    },
  ];

  return (
    <div className="flex flex-wrap gap-2 text-xs">
      {buttons.map(({ key, tone, label }) => (
        <button
          key={key}
          type="button"
          data-testid={`${testIdPrefix}-${key}`}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={getScanFilterButtonClass(value === key, tone)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
