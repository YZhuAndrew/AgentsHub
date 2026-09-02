import type {
  SkillAnalysisRunResult,
  SkillAnalysisProgressDetail,
} from "@agentshub/shared/types";

import type {
  SkillAnalysisProgressState,
  SkillAnalysisSlice,
  SkillStoreGet,
  SkillStoreSet,
} from "./skill-store-types";

function createAnalysisProgressState(): SkillAnalysisProgressState {
  return {
    running: false,
    phase: null,
    index: 0,
    total: 0,
    skillNames: [],
  };
}

function generateAnalysisRequestId(): string {
  return `analysis-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export function createSkillAnalysisSlice(
  set: SkillStoreSet,
  get: SkillStoreGet,
): SkillAnalysisSlice {
  return {
    analysisProgress: createAnalysisProgressState(),
    lastAnalysisResult: null,

    startCategoryAnalysis: async (options) => {
      const progress = get().analysisProgress;
      if (progress.running) return null;

      const requestId = generateAnalysisRequestId();
      set({
        analysisProgress: { ...createAnalysisProgressState(), running: true },
        lastAnalysisResult: null,
      });

      let unsubscribe: (() => void) | undefined;
      let result: SkillAnalysisRunResult | null = null;
      try {
        unsubscribe = window.api.skill.onAnalysisCategoriesProgress(
          (progress: SkillAnalysisProgressDetail) => {
            if (progress.requestId !== requestId) return;
            set({
              analysisProgress: {
                running: progress.phase !== "completed" && progress.phase !== "cancelled" && progress.phase !== "failed",
                phase: progress.phase,
                index: progress.index ?? 0,
                total: progress.total ?? 0,
                skillNames: progress.skillNames ?? [],
              },
            });
          },
        );

        result = await window.api.skill.analyzeCategories({
          aiConfig: options.aiConfig,
          incremental: options.incremental === true,
          skillIds: options.skillIds,
          requestId,
        });
        set({ lastAnalysisResult: result });
        set({
          // Final state is set authoritatively here; the last progress
          // event may have been dropped or raced with completion.
          analysisProgress: {
            ...createAnalysisProgressState(),
            phase: "completed",
          },
        });
        // Analysis writes straight to the DB; refresh the cached list so
        // every surface (index view, my-skills list) reflects new fields.
        await get().loadSkills({ preferCache: false });
        return result;
      } catch (error) {
        set({
          analysisProgress: { ...createAnalysisProgressState(), running: false },
        });
        throw error;
      } finally {
        unsubscribe?.();
      }
    },

    cancelCategoryAnalysis: async () => {
      return window.api.skill.cancelCategoryAnalysis();
    },

    setSkillAnalysis: async (skillId, params) => {
      const updated = await window.api.skill.setSkillAnalysis(skillId, params);
      if (updated) {
        set({
          skills: get().skills.map((skill) =>
            skill.id === updated.id ? updated : skill,
          ),
        });
      }
      return updated;
    },

    renameAnalysisCategory: async (fromCategory, toCategory) => {
      const { renamed } = await window.api.skill.renameAnalysisCategory(
        fromCategory,
        toCategory,
      );
      if (renamed > 0) {
        await get().loadSkills({ preferCache: false });
      }
      return renamed;
    },
  };
}
