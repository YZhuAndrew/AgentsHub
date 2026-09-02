import type {
  SafetyScanAIConfig,
  SkillAnalysisProgressDetail,
  SkillAnalysisRunResult,
} from "@agentshub/shared/types";
import {
  computeSkillAnalysisContentHash,
  runSkillCategoryAnalysis,
  type SkillAnalysisChatClient,
  type SkillAnalysisInputSkill,
} from "@agentshub/core/skills/skill-category-analysis";

import type { SkillDB } from "../database/skill";
import { chatCompletion } from "./ai-client";

/**
 * Single-flight skill category-analysis job owned by the main process.
 * Progress details are pushed through the caller-provided callback (the IPC
 * handler binds it to a never-throw sender); cancellation is cooperative
 * and takes effect between batches.
 */

export interface SkillCategoryAnalysisJobOptions {
  aiConfig: SafetyScanAIConfig;
  incremental?: boolean;
  /**
   * Restrict the run to these skill ids. Explicitly requested skills are
   * always re-analyzed regardless of the incremental flag.
   */
  skillIds?: string[];
  requestId: string;
  onProgress?: (detail: Omit<SkillAnalysisProgressDetail, "requestId">) => void;
}

/**
 * Pure filter: keep only the requested skills, preserving the caller's id
 * order. Unknown ids are ignored; an empty/absent list means "all skills".
 */
export function filterAnalysisInputsBySkillIds(
  inputs: SkillAnalysisInputSkill[],
  skillIds: string[] | undefined,
): SkillAnalysisInputSkill[] {
  if (!skillIds || skillIds.length === 0) return inputs;
  const wanted = new Set(skillIds);
  return inputs.filter((input) => wanted.has(input.id));
}

const activeJob: { requestId: string | null; cancelRequested: boolean } = {
  requestId: null,
  cancelRequested: false,
};

export function isCategoryAnalysisRunning(): boolean {
  return activeJob.requestId !== null;
}

/** Returns true when a running job was marked for cancellation. */
export function cancelCategoryAnalysis(): boolean {
  if (activeJob.requestId === null) return false;
  activeJob.cancelRequested = true;
  return true;
}

function buildChatClient(): SkillAnalysisChatClient {
  return {
    complete: (config, messages, options) =>
      chatCompletion(config, messages, options),
  };
}

export async function runSkillCategoryAnalysisJob(
  db: SkillDB,
  options: SkillCategoryAnalysisJobOptions,
): Promise<SkillAnalysisRunResult> {
  const {
    aiConfig,
    incremental = false,
    skillIds,
    requestId,
    onProgress,
  } = options;

  if (activeJob.requestId !== null) {
    throw new Error(
      `A skill category analysis is already running (requestId: ${activeJob.requestId})`,
    );
  }
  if (
    !aiConfig ||
    typeof aiConfig !== "object" ||
    typeof aiConfig.apiKey !== "string" ||
    !aiConfig.apiKey ||
    typeof aiConfig.apiUrl !== "string" ||
    !aiConfig.apiUrl ||
    typeof aiConfig.model !== "string" ||
    !aiConfig.model
  ) {
    throw new Error(
      "skill:analyzeCategories requires a configured AI model (apiKey, apiUrl, model)",
    );
  }

  activeJob.requestId = requestId;
  activeJob.cancelRequested = false;
  try {
    const allSkills = db.getAll();
    // Explicitly requested skills bypass the incremental skip: the caller
    // (detail-page re-analysis) always wants a fresh analysis.
    const targets = skillIds?.length
      ? filterAnalysisInputsBySkillIds(
          allSkills.map(toAnalysisInput),
          skillIds,
        ).map((input) => input.id)
      : null;
    const inputs: SkillAnalysisInputSkill[] = allSkills
      .map(toAnalysisInput)
      .filter((input) => !targets || targets.includes(input.id));
    const storedHashBySkillId = new Map<
      string,
      string | null | undefined
    >();
    const analyzedSkillIds = new Set<string>();
    for (const skill of allSkills) {
      storedHashBySkillId.set(skill.id, skill.ai_analysis_content_hash ?? null);
      if (skill.ai_analyzed_at != null && targets === null) {
        analyzedSkillIds.add(skill.id);
      }
    }

    onProgress?.({ phase: "preparing" });

    const result = await runSkillCategoryAnalysis({
      skills: inputs,
      storedHashBySkillId,
      analyzedSkillIds,
      incremental: targets === null && incremental,
      aiConfig,
      chat: buildChatClient(),
      persist: (entry) => {
        db.updateAnalysisFields(entry.skillId, {
          aiCategories: entry.categories,
          aiSummary: entry.summary || null,
          analyzedAt: entry.analyzedAt,
          contentHash: entry.contentHash,
        });
      },
      onProgress: (detail) => onProgress?.(detail),
      shouldCancel: () => activeJob.cancelRequested,
    });
    return result;
  } finally {
    activeJob.requestId = null;
    activeJob.cancelRequested = false;
  }
}

function toAnalysisInput(skill: {
  id: string;
  name: string;
  description?: string | null;
  content?: string | null;
}): SkillAnalysisInputSkill {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description ?? null,
    content: skill.content ?? null,
  };
}

export { computeSkillAnalysisContentHash };
