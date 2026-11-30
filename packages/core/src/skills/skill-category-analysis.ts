import { createHash } from "node:crypto";

import type {
  SafetyScanAIConfig,
  SkillAnalysisProgressDetail,
} from "@agentshub/shared/types";
import { CATEGORY_PATH_SEPARATOR } from "@agentshub/shared/utils/skill-category-path";

import type { AIChatMessage } from "../ai-client";

/**
 * Pure logic and batch orchestration for AI skill category analysis.
 * The desktop main process adapts this module to the real chat client,
 * database, and IPC progress channels; everything here is injectable so
 * the batching, normalization, incremental, and cancellation behavior can
 * be tested without Electron or network access.
 */

export const SKILL_ANALYSIS_MAX_CATEGORIES = 6;
export const SKILL_ANALYSIS_MAX_CATEGORY_LENGTH = 24;
/** Two-level taxonomy: "大类/小类". Deeper inputs truncate to two segments. */
export const SKILL_ANALYSIS_MAX_CATEGORY_DEPTH = 2;
export const SKILL_ANALYSIS_MAX_SUMMARY_LENGTH = 200;
export const SKILL_ANALYSIS_CONTENT_TRUNCATE = 2000;
export const SKILL_ANALYSIS_BATCH_SIZE = 10;

export interface SkillAnalysisInputSkill {
  id: string;
  name: string;
  description?: string | null;
  content?: string | null;
}

export interface SkillAnalysisChatClient {
  complete(
    config: SafetyScanAIConfig,
    messages: AIChatMessage[],
    options?: {
      temperature?: number;
      maxTokens?: number;
      responseFormat?: { type: "text" | "json_object" };
    },
  ): Promise<{ content: string }>;
}

export interface SkillAnalysisEntry {
  name: string;
  categories: string[];
  summary: string;
}

export interface SkillCategoryAnalysisRunResult {
  analyzedSkillIds: string[];
  skippedSkillIds: string[];
  failed: Array<{ skillId: string; message: string }>;
  cancelled: boolean;
}

type AnalysisPhase = SkillAnalysisProgressDetail["phase"];

export type AnalysisProgressCallback = (detail: {
  phase: AnalysisPhase;
  index?: number;
  total?: number;
  skillNames?: string[];
}) => void;

/** Deterministic content hash used to detect skills needing re-analysis. */
export function computeSkillAnalysisContentHash(
  skill: Pick<SkillAnalysisInputSkill, "name" | "description" | "content">,
): string {
  return createHash("sha256")
    .update(
      `${skill.name}\n${skill.description ?? ""}\n${skill.content ?? ""}`,
    )
    .digest("hex");
}

/**
 * Normalize model-provided category labels: trim, drop empties and
 * non-strings, normalize two-level "major/minor" paths (at most one
 * separator; deeper inputs truncate to the first two segments), truncate
 * overlong labels, dedupe case-insensitively, and cap the per-skill count.
 */
export function normalizeAnalysisCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const segments = trimmed
      .split(CATEGORY_PATH_SEPARATOR)
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0)
      .slice(0, SKILL_ANALYSIS_MAX_CATEGORY_DEPTH);
    if (segments.length === 0) continue;
    const boundedPath = segments
      .join(CATEGORY_PATH_SEPARATOR)
      .slice(0, SKILL_ANALYSIS_MAX_CATEGORY_LENGTH);
    const key = boundedPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(boundedPath);
    if (result.length >= SKILL_ANALYSIS_MAX_CATEGORIES) break;
  }
  return result;
}

/** Normalize a model-provided summary: string-only, trimmed, capped. */
export function normalizeAnalysisSummary(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > SKILL_ANALYSIS_MAX_SUMMARY_LENGTH
    ? trimmed.slice(0, SKILL_ANALYSIS_MAX_SUMMARY_LENGTH)
    : trimmed;
}

/** Strip a wrapping markdown code fence, if any. */
function stripJsonFence(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/, "").replace(/```\s*$/, "");
  }
  return cleaned;
}

/**
 * Parse and normalize the raw model response. Returns entries with a
 * usable name only; malformed JSON or unexpected shapes yield `[]`.
 */
export function parseSkillAnalysisResponse(
  raw: string,
): SkillAnalysisEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFence(raw));
  } catch {
    return [];
  }
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed as { skills?: unknown } | null)?.skills;
  if (!Array.isArray(list)) return [];

  const entries: SkillAnalysisEntry[] = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (!name) continue;
    entries.push({
      name,
      categories: normalizeAnalysisCategories(record.categories),
      summary: normalizeAnalysisSummary(record.summary),
    });
  }
  return entries;
}

/** Build the chat messages for one analysis batch. */
export function buildSkillAnalysisPrompt(
  batch: SkillAnalysisInputSkill[],
): { system: string; user: string } {
  const system = [
    "You are a skill taxonomy analyst.",
    "You classify AI-agent skill documents into short Chinese category labels and write a one-line Chinese purpose summary.",
    'Respond with STRICT JSON only, no prose: {"skills":[{"name":"<exact input skill name>","categories":["<中文类别>"],"summary":"<不超过50字的一句话中文用途摘要>"}]}',
    "Rules: 1 to 6 categories per skill; use a two-level path \"大类/小类\" when a useful subcategory exists, otherwise a flat \"大类\"; the 大类 is a short Chinese label freely derived from the skill's domain (e.g. 写作, 代码开发, 生图配图); the 小类 is an optional short refinement (e.g. 写作/博客, 写作/文档, 生图配图/插画); reuse the same label for the same kind of skill across the batch; at most one \"/\" per category; never invent fields beyond name, categories, summary.",
  ].join("\n");

  const sections = batch.map((skill, index) => {
    const content = skill.content ?? "";
    const truncated =
      content.length > SKILL_ANALYSIS_CONTENT_TRUNCATE
        ? content.slice(0, SKILL_ANALYSIS_CONTENT_TRUNCATE)
        : content;
    return [
      `[${index + 1}] name: ${skill.name}`,
      `description: ${skill.description ?? ""}`,
      "content:",
      truncated,
    ].join("\n");
  });

  const user = [
    "Classify each skill below. Return STRICT JSON matching the schema from the system message, using the exact input skill names.",
    "",
    ...sections,
  ].join("\n");

  return { system, user };
}

export interface RunSkillCategoryAnalysisParams {
  /** Full candidate skill set; batching and skipping are derived from it. */
  skills: SkillAnalysisInputSkill[];
  /** Stored content hash per skill id, used for incremental runs. */
  storedHashBySkillId?: Map<string, string | null | undefined>;
  /** Skill ids that already have an analysis (ai_analyzed_at != null). */
  analyzedSkillIds?: Set<string>;
  /** Skip skills whose stored hash still matches; defaults to false. */
  incremental?: boolean;
  aiConfig: SafetyScanAIConfig;
  chat: SkillAnalysisChatClient;
  persist: (entry: {
    skillId: string;
    categories: string[];
    summary: string;
    analyzedAt: number;
    contentHash: string;
  }) => void;
  onProgress?: AnalysisProgressCallback;
  shouldCancel?: () => boolean;
  now?: () => number;
  batchSize?: number;
  batchDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function sanitizeErrorMessage(error: unknown): string {
  const message =
    error instanceof Error ? error.message : String(error ?? "unknown error");
  return message.length > 200 ? `${message.slice(0, 200)}…` : message;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run a full or incremental category-analysis pass over the given skills.
 * Batches are processed sequentially so failures stay isolated per batch
 * and cancellation takes effect between batches without losing the
 * already-persisted results.
 */
export async function runSkillCategoryAnalysis(
  params: RunSkillCategoryAnalysisParams,
): Promise<SkillCategoryAnalysisRunResult> {
  const {
    skills,
    storedHashBySkillId = new Map(),
    analyzedSkillIds = new Set<string>(),
    incremental = false,
    aiConfig,
    chat,
    persist,
    onProgress,
    shouldCancel,
    now = Date.now,
    batchSize = SKILL_ANALYSIS_BATCH_SIZE,
    batchDelayMs = 500,
    sleep = defaultSleep,
  } = params;

  const result: SkillCategoryAnalysisRunResult = {
    analyzedSkillIds: [],
    skippedSkillIds: [],
    failed: [],
    cancelled: false,
  };

  const pending = incremental
    ? skills.filter((skill) => {
        if (!analyzedSkillIds.has(skill.id)) return true;
        const stored = storedHashBySkillId.get(skill.id);
        return stored !== computeSkillAnalysisContentHash(skill);
      })
    : skills;
  result.skippedSkillIds = incremental
    ? skills
        .filter((skill) => !pending.includes(skill))
        .map((skill) => skill.id)
    : [];

  const batches = chunk(pending, batchSize);
  if (batches.length === 0) {
    onProgress?.({ phase: "completed", index: 0, total: 0 });
    return result;
  }

  for (let index = 0; index < batches.length; index += 1) {
    if (shouldCancel?.()) {
      result.cancelled = true;
      onProgress?.({
        phase: "cancelled",
        index: index + 1,
        total: batches.length,
      });
      return result;
    }

    const batch = batches[index];
    onProgress?.({
      phase: "analyzing",
      index: index + 1,
      total: batches.length,
      skillNames: batch.map((skill) => skill.name),
    });

    const { system, user } = buildSkillAnalysisPrompt(batch);
    const byName = new Map<string, SkillAnalysisInputSkill>();
    for (const skill of batch) {
      byName.set(skill.name.toLowerCase(), skill);
    }

    const messages: AIChatMessage[] = [
      { role: "system", content: system },
      { role: "user", content: user },
    ];

    try {
      const response = await chat.complete(aiConfig, messages, {
        temperature: 0.2,
        maxTokens: 2000,
        responseFormat: { type: "json_object" },
      });
      const entries = parseSkillAnalysisResponse(response.content);
      const handled = new Set<string>();
      for (const entry of entries) {
        const skill = byName.get(entry.name.toLowerCase());
        if (!skill || handled.has(skill.id)) continue;
        handled.add(skill.id);
        if (entry.categories.length === 0) {
          result.failed.push({
            skillId: skill.id,
            message: `AI returned no valid categories for skill "${skill.name}"`,
          });
          continue;
        }
        persist({
          skillId: skill.id,
          categories: entry.categories,
          summary: entry.summary,
          analyzedAt: now(),
          contentHash: computeSkillAnalysisContentHash(skill),
        });
        result.analyzedSkillIds.push(skill.id);
      }
      for (const skill of batch) {
        if (!handled.has(skill.id)) {
          result.failed.push({
            skillId: skill.id,
            message: `AI response has no entry for skill "${skill.name}"`,
          });
        }
      }
    } catch (error) {
      for (const skill of batch) {
        result.failed.push({
          skillId: skill.id,
          message: sanitizeErrorMessage(error),
        });
      }
    }

    if (index < batches.length - 1) {
      await sleep(batchDelayMs);
    }
  }

  onProgress?.({
    phase: "completed",
    index: batches.length,
    total: batches.length,
  });
  return result;
}
