import { useCallback, useMemo, useState } from "react";
import type { TFunction } from "i18next";

import { useSkillStore } from "../../stores/skill.store";
import { useSettingsStore } from "../../stores/settings.store";
import { getSkillAnalysisAIConfig } from "../../stores/skill/skill-store-domain";
import {
  addCategoryToCategories,
  applyCategoryTransformToSkills,
  removeCategoryFromCategories,
  removeCategoryScopeInCategories,
  renameMajorInCategories,
  type CategoryBatchSummary,
} from "../../services/skill-category-batch";
import { useToast } from "../ui/Toast";

/**
 * Orchestration for the index management page: batch category edits loop the
 * existing per-skill `setSkillAnalysis` IPC (independently atomic per skill,
 * failures counted, no rollback), and targeted re-analysis reuses the
 * existing analysis job with an explicit `skillIds` scope.
 */
export function useSkillIndexManagement(options: { t: TFunction }) {
  const { t } = options;
  const { showToast } = useToast();
  const aiModels = useSettingsStore((state) => state.aiModels);
  const modelRouteDefaults = useSettingsStore(
    (state) => state.modelRouteDefaults,
  );
  const analysisRunning = useSkillStore(
    (state) => state.analysisProgress.running,
  );
  const [batchBusy, setBatchBusy] = useState(false);

  const aiConfig = useMemo(
    () =>
      getSkillAnalysisAIConfig({
        aiModels: aiModels ?? [],
        modelRouteDefaults,
      }),
    [aiModels, modelRouteDefaults],
  );

  const runBatch = useCallback(
    async (
      skillIds: string[],
      transform: (categories: string[]) => string[],
    ): Promise<CategoryBatchSummary> => {
      if (skillIds.length === 0) {
        return { updated: 0, failed: 0 };
      }
      setBatchBusy(true);
      try {
        const summary = await applyCategoryTransformToSkills(
          skillIds,
          transform,
          {
            getSkill: (id) =>
              useSkillStore.getState().skills.find((skill) => skill.id === id),
            setSkillAnalysis: (id, params) =>
              useSkillStore.getState().setSkillAnalysis(id, params),
          },
        );
        const message =
          t("skill.analysis.batchSummary", "已更新 {{count}} 个技能", {
            count: summary.updated,
          }) +
          (summary.failed > 0
            ? t("skill.analysis.batchFailedSuffix", "，{{count}} 个失败", {
                count: summary.failed,
              })
            : "");
        showToast(message, summary.failed > 0 ? "warning" : "success");
        return summary;
      } finally {
        setBatchBusy(false);
      }
    },
    [showToast, t],
  );

  const batchAddCategory = useCallback(
    (skillIds: string[], category: string) =>
      runBatch(skillIds, (categories) =>
        addCategoryToCategories(categories, category),
      ),
    [runBatch],
  );

  const batchRemoveCategory = useCallback(
    (skillIds: string[], category: string) =>
      runBatch(skillIds, (categories) =>
        removeCategoryFromCategories(categories, category),
      ),
    [runBatch],
  );

  const batchRemoveCategoryScope = useCallback(
    (skillIds: string[], scope: string) =>
      runBatch(skillIds, (categories) =>
        removeCategoryScopeInCategories(categories, scope),
      ),
    [runBatch],
  );

  const renameCategoryMajor = useCallback(
    (skillIds: string[], from: string, to: string) =>
      runBatch(skillIds, (categories) =>
        renameMajorInCategories(categories, from, to),
      ),
    [runBatch],
  );

  const reanalyzeSkillIds = useCallback(
    async (skillIds: string[]) => {
      if (analysisRunning || skillIds.length === 0 || !aiConfig) {
        return null;
      }
      try {
        return await useSkillStore.getState().startCategoryAnalysis({
          aiConfig,
          incremental: false,
          skillIds,
        });
      } catch {
        // Error surface: the store resets progress state and the view shows
        // the failure via lastAnalysisResult.
        return null;
      }
    },
    [aiConfig, analysisRunning],
  );

  return {
    aiConfig,
    analysisRunning,
    batchAddCategory,
    batchBusy,
    batchRemoveCategory,
    batchRemoveCategoryScope,
    renameCategoryMajor,
    reanalyzeSkillIds,
  };
}
