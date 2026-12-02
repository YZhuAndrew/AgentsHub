import { Suspense } from "react";
import { useTranslation } from "react-i18next";

import { Spinner } from "../ui/Spinner";
import { SkillFullDetailPage } from "./SkillFullDetailPage";
import { SkillRenderBoundary } from "./SkillRenderBoundary";
import { SkillViewTransition } from "./SkillViewTransition";

interface SkillDetailOverlayProps {
  skillId: string;
  /** Back action: clears the store selection. */
  onBack: () => void;
  /** Retry action: reload skills then deployed status. */
  onRetry: () => void;
}

/**
 * Full-surface detail overlay for the my-skills list: the list stays mounted
 * underneath so backing out restores scroll position and filter state
 * (same pattern as the index view).
 * my-skills 列表的全幅详情覆盖层：列表在下方保持挂载，返回时滚动位置与
 * 筛选状态原样保留（与索引视图同一模式）。
 */
export function SkillDetailOverlay({
  skillId,
  onBack,
  onRetry,
}: SkillDetailOverlayProps) {
  const { t } = useTranslation();
  return (
    <div className="absolute inset-0 z-20 overflow-hidden bg-background">
      <SkillViewTransition viewKey={`detail-${skillId}`}>
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center">
              <Spinner />
            </div>
          }
        >
          <SkillRenderBoundary
            resetKey={skillId}
            title={t(
              "skill.detailRenderError",
              "This skill cannot be opened right now",
            )}
            description={t(
              "skill.detailRenderErrorHint",
              "This render error was contained so the page stays usable. You can go back to the list or retry loading the detail view now.",
            )}
            primaryActionLabel={t("common.back", "Back")}
            onPrimaryAction={onBack}
            secondaryActionLabel={t("common.retry", "Retry")}
            onSecondaryAction={onRetry}
          >
            <SkillFullDetailPage />
          </SkillRenderBoundary>
        </Suspense>
      </SkillViewTransition>
    </div>
  );
}
