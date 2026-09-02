import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Loader2Icon,
  PencilLineIcon,
  RefreshCwIcon,
  TagIcon,
} from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { useSkillStore } from "../../stores/skill.store";
import { useSettingsStore } from "../../stores/settings.store";
import { getSkillAnalysisAIConfig } from "../../stores/skill/skill-store-domain";
import {
  getSkillAnalysisCategories,
  isSkillAnalyzed,
} from "../../services/skill-category-index";
import { Button } from "../ui/Button";
import { Textarea } from "../ui";
import { SkillCategoryEditModal } from "./SkillCategoryEditModal";

/**
 * Detail-page tab showing one skill's AI category analysis: categories,
 * purpose summary, analysis time. Supports inline editing (same persistence
 * path as the index view) and single-skill re-analysis.
 */
export function SkillAnalysisPanel({ skill }: { skill: Skill }) {
  const { t } = useTranslation();
  const analysisProgress = useSkillStore((state) => state.analysisProgress);
  const startCategoryAnalysis = useSkillStore(
    (state) => state.startCategoryAnalysis,
  );
  const setSkillAnalysis = useSkillStore((state) => state.setSkillAnalysis);
  const aiModels = useSettingsStore((state) => state.aiModels);
  const modelRouteDefaults = useSettingsStore(
    (state) => state.modelRouteDefaults,
  );

  const [editingCategories, setEditingCategories] = useState(false);
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState<string | null>(null);
  const [savingSummary, setSavingSummary] = useState(false);

  const categories = getSkillAnalysisCategories(skill);
  const analyzed = isSkillAnalyzed(skill);
  const aiConfig = getSkillAnalysisAIConfig({
    aiModels: aiModels ?? [],
    modelRouteDefaults,
  });
  const thisSkillRunning =
    analysisProgress.running && analysisProgress.skillNames.includes(skill.name);

  const startReanalysis = () => {
    if (!aiConfig) return;
    void startCategoryAnalysis({
      aiConfig,
      skillIds: [skill.id],
    }).catch(() => {
      // State resets in the store; the panel reflects the failure via the
      // unchanged analysis fields.
    });
  };

  const saveSummary = async () => {
    if (summaryDraft === null) return;
    setSavingSummary(true);
    try {
      await setSkillAnalysis(skill.id, {
        aiCategories: getSkillAnalysisCategories(skill),
        aiSummary: summaryDraft.trim() || null,
      });
      setEditingSummary(false);
      setSummaryDraft(null);
    } finally {
      setSavingSummary(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-6 py-5">
      <div className="flex flex-col gap-5">
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <TagIcon className="h-4 w-4 text-primary" />
              {t("skill.analysis.categoriesLabel", "类别")}
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setEditingCategories(true)}>
              <PencilLineIcon className="mr-1 h-3.5 w-3.5" />
              {t("skill.analysis.editCategories", "编辑类别")}
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {analyzed && categories.length > 0 ? (
              categories.map((category) => (
                <span
                  key={category}
                  className="rounded-full bg-primary/10 px-2.5 py-1 text-sm text-primary"
                >
                  {category}
                </span>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("skill.analysis.noCategories", "暂无类别")}
                {analyzed ? "" : t("skill.analysis.notAnalyzedHint", "（该技能尚未分析过）")}
              </p>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {t("skill.analysis.summaryLabel", "用途摘要")}
            </h3>
            {analyzed && !editingSummary && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSummaryDraft(skill.ai_analysis_summary ?? "");
                  setEditingSummary(true);
                }}
              >
                <PencilLineIcon className="mr-1 h-3.5 w-3.5" />
                {t("skill.analysis.editSummary", "编辑摘要")}
              </Button>
            )}
          </div>
          {editingSummary ? (
            <div className="mt-2 flex flex-col gap-2">
              <Textarea
                value={summaryDraft ?? ""}
                rows={3}
                maxLength={200}
                placeholder={t("skill.analysis.summaryPlaceholder", "一句话描述这个技能的用途（≤200 字）")}
                onChange={(event) => setSummaryDraft(event.target.value)}
                aria-label={t("skill.analysis.summaryLabel", "用途摘要")}
              />
              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditingSummary(false);
                    setSummaryDraft(null);
                  }}
                >
                  {t("common.cancel", "取消")}
                </Button>
                <Button size="sm" disabled={savingSummary} onClick={() => void saveSummary()}>
                  {savingSummary ? t("common.saving", "保存中…") : t("common.save", "保存")}
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm leading-relaxed">
              {skill.ai_analysis_summary || (
                <span className="text-muted-foreground">
                  {t("skill.analysis.noSummary", "暂无摘要")}
                </span>
              )}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-sm font-semibold">
                {t("skill.analysis.reanalysisTitle", "重新分析")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {analyzed
                  ? t("skill.analysis.lastAnalyzedAt", {
                      defaultValue: "上次分析：{{time}}",
                      time: formatDateTime(skill.ai_analyzed_at),
                    })
                  : t("skill.analysis.notAnalyzedHint", "该技能尚未分析过。")}
              </p>
            </div>
            {thisSkillRunning ? (
              <Button variant="secondary" size="sm" disabled>
                <Loader2Icon className="mr-1 h-3.5 w-3.5 animate-spin" />
                {t("skill.analysis.runningBadge", "分析中…")}
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={!aiConfig}
                title={
                  aiConfig
                    ? undefined
                    : t("skill.analysis.aiNotConfigured", "尚未配置可用的 AI 模型，请先在设置中配置模型后再运行分析。")
                }
                onClick={startReanalysis}
              >
                <RefreshCwIcon className="mr-1 h-3.5 w-3.5" />
                {t("skill.analysis.reanalyze", "重新分析此技能")}
              </Button>
            )}
          </div>
        </section>
      </div>

      {editingCategories && (
        <SkillCategoryEditModal
          skill={skill}
          onClose={() => setEditingCategories(false)}
          onSave={async (nextCategories) => {
            await setSkillAnalysis(skill.id, { aiCategories: nextCategories });
            setEditingCategories(false);
          }}
        />
      )}
    </div>
  );
}

function formatDateTime(value: number | null | undefined): string {
  if (value == null) return "";
  try {
    return new Date(value).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}
