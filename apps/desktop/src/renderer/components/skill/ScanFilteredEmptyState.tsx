import { SearchXIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

interface ScanFilteredEmptyStateProps {
  onClearFilters: () => void;
  className?: string;
}

/**
 * Empty state for scanned skill lists whose rows exist but are all hidden by
 * the active search keyword or status filters. Distinguishes this case from
 * a truly empty scan result and offers a one-click reset of both.
 */
export function ScanFilteredEmptyState({
  onClearFilters,
  className = "",
}: ScanFilteredEmptyStateProps) {
  const { t } = useTranslation();

  return (
    <div
      data-testid="scan-filtered-empty"
      className={`border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground ${className}`}
    >
      <SearchXIcon
        aria-hidden="true"
        className="mx-auto mb-3 h-10 w-10 opacity-30"
      />
      <div className="font-medium text-foreground">
        {t("skill.scanFilteredEmptyTitle", "No matching skills")}
      </div>
      <p className="mt-1 text-xs leading-5">
        {t(
          "skill.scanFilteredEmptyHint",
          "A search keyword or filter is hiding skills here.",
        )}
      </p>
      <button
        type="button"
        data-testid="scan-filtered-empty-clear"
        onClick={onClearFilters}
        className="mt-3 inline-flex h-8 items-center justify-center rounded-lg border border-border bg-background/70 px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
      >
        {t("skill.scanFilteredEmptyClear", "Clear search & filters")}
      </button>
    </div>
  );
}
