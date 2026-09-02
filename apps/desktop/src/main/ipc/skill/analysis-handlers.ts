import { ipcMain } from "electron";
import type { IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants/ipc-channels";
import type {
  SafetyScanAIConfig,
  SkillAnalysisProgressDetail,
  SkillAnalysisRunOptions,
  UpdateSkillAnalysisParams,
} from "@agentshub/shared/types";
import { normalizeAnalysisCategories } from "@agentshub/core/skills/skill-category-analysis";

import type { SkillIPCContext } from "./shared";
import {
  cancelCategoryAnalysis,
  runSkillCategoryAnalysisJob,
} from "../../services/skill-category-analysis";

/**
 * Build a never-throwing progress emitter bound to the requesting renderer.
 * Progress must never affect the operation when the renderer is gone.
 */
function createAnalysisProgressSender(
  event: IpcMainInvokeEvent,
  requestId: string,
): (detail: Omit<SkillAnalysisProgressDetail, "requestId">) => void {
  const sender = event.sender;
  return (detail) => {
    try {
      sender.send(IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES_PROGRESS, {
        ...detail,
        requestId,
      } satisfies SkillAnalysisProgressDetail);
    } catch {
      // Renderer may be gone; ignore.
    }
  };
}

function isValidAIConfig(value: unknown): value is SafetyScanAIConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const config = value as Partial<SafetyScanAIConfig>;
  return (
    typeof config.apiKey === "string" &&
    config.apiKey.length > 0 &&
    typeof config.apiUrl === "string" &&
    config.apiUrl.length > 0 &&
    typeof config.model === "string" &&
    config.model.length > 0
  );
}

export function registerSkillAnalysisHandlers({ db }: SkillIPCContext): void {
  ipcMain.handle(
    IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES,
    async (event, options: unknown) => {
      if (!options || typeof options !== "object" || Array.isArray(options)) {
        throw new Error("skill:analyzeCategories requires an options object");
      }
      const {
        aiConfig,
        incremental,
        requestId,
        skillIds,
      } = options as Partial<SkillAnalysisRunOptions>;
      if (!isValidAIConfig(aiConfig)) {
        throw new Error(
          "skill:analyzeCategories requires an AI model config with apiKey, apiUrl, and model",
        );
      }
      if (typeof requestId !== "string" || requestId.trim().length === 0) {
        throw new Error(
          "skill:analyzeCategories requires a non-empty requestId",
        );
      }
      if (
        skillIds !== undefined &&
        (!Array.isArray(skillIds) ||
          skillIds.some(
            (id) => typeof id !== "string" || id.trim().length === 0,
          ))
      ) {
        throw new Error(
          "skill:analyzeCategories skillIds must be an array of non-empty strings",
        );
      }

      const emit = createAnalysisProgressSender(event, requestId);
      return runSkillCategoryAnalysisJob(db, {
        aiConfig,
        incremental: incremental === true,
        skillIds: Array.isArray(skillIds)
          ? Array.from(
              new Set(
                (skillIds as string[]).map((id) => id.trim()),
              ),
            )
          : undefined,
        requestId,
        onProgress: emit,
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILL_ANALYZE_CATEGORIES_CANCEL, async () => {
    return cancelCategoryAnalysis();
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SET_SKILL_ANALYSIS,
    async (_, skillId: unknown, params: unknown) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error("skill:setSkillAnalysis requires a non-empty skillId");
      }
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        throw new Error("skill:setSkillAnalysis requires a params object");
      }
      const {
        aiCategories,
        aiSummary,
      } = params as Partial<UpdateSkillAnalysisParams>;
      if (!Array.isArray(aiCategories)) {
        throw new Error(
          "skill:setSkillAnalysis requires aiCategories as a string array",
        );
      }
      if (
        aiSummary !== undefined &&
        aiSummary !== null &&
        typeof aiSummary !== "string"
      ) {
        throw new Error(
          "skill:setSkillAnalysis aiSummary must be a string or null",
        );
      }

      const existing = db.getById(skillId);
      if (!existing) {
        throw new Error(`Skill not found: ${skillId}`);
      }

      // Apply the same normalization as AI output so manual edits obey the
      // same constraints; the stored content hash is preserved so an
      // incremental run does not immediately overwrite the manual edit.
      const normalized = normalizeAnalysisCategories(aiCategories);
      return db.updateAnalysisFields(skillId, {
        aiCategories: normalized,
        // undefined keeps the existing summary; explicit null clears it
        aiSummary:
          aiSummary === undefined
            ? (existing.ai_analysis_summary ?? null)
            : aiSummary,
        analyzedAt: Date.now(),
        contentHash: existing.ai_analysis_content_hash ?? null,
      });
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_RENAME_ANALYSIS_CATEGORY,
    async (_, fromCategory: unknown, toCategory: unknown) => {
      if (
        typeof fromCategory !== "string" ||
        fromCategory.trim().length === 0
      ) {
        throw new Error(
          "skill:renameAnalysisCategory requires a non-empty source category",
        );
      }
      if (typeof toCategory !== "string" || toCategory.trim().length === 0) {
        throw new Error(
          "skill:renameAnalysisCategory requires a non-empty target category",
        );
      }
      const renamed = db.renameAnalysisCategory(fromCategory, toCategory);
      return { renamed };
    },
  );
}
