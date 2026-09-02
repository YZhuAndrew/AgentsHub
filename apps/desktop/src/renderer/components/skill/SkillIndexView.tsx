import {
  memo,
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  LibraryBigIcon,
  Loader2Icon,
  PencilLineIcon,
  PlayIcon,
  RefreshCwIcon,
  SearchIcon,
  SquareIcon,
  TagIcon,
} from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { useSkillStore } from "../../stores/skill.store";
import { useSettingsStore } from "../../stores/settings.store";
import { getSkillAnalysisAIConfig } from "../../stores/skill/skill-store-domain";
import {
  buildSkillCategoryIndex,
  getSkillAnalysisCategories,
} from "../../services/skill-category-index";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Modal } from "../ui";
import { SkillCategoryEditModal } from "./SkillCategoryEditModal";

interface SkillIndexViewProps {
  /** Open a skill in the my-skills detail view. */
  onOpenSkill?: (skillId: string) => void;
}

type StatusFilter = "all" | "analyzed" | "unanalyzed";
type SortKey = "updated" | "name" | "analyzed";

const STATUS_FILTERS: StatusFilter[] = ["all", "analyzed", "unanalyzed"];

export function SkillIndexView({ onOpenSkill }: SkillIndexViewProps) {
  const { t } = useTranslation();
  const skills = useSkillStore((state) => state.skills);
  // Subscribe to the running flag only: per-batch progress ticks are
  // isolated inside AnalysisProgressIndicator so the card grid does not
  // re-render while an analysis run streams updates.
  const isRunning = useSkillStore((state) => state.analysisProgress.running);
  const lastAnalysisResult = useSkillStore((state) => state.lastAnalysisResult);
  const startCategoryAnalysis = useSkillStore(
    (state) => state.startCategoryAnalysis,
  );
  const cancelCategoryAnalysis = useSkillStore(
    (state) => state.cancelCategoryAnalysis,
  );
  const setSkillAnalysis = useSkillStore((state) => state.setSkillAnalysis);
  const renameAnalysisCategory = useSkillStore(
    (state) => state.renameAnalysisCategory,
  );
  const aiModels = useSettingsStore((state) => state.aiModels);
  const modelRouteDefaults = useSettingsStore(
    (state) => state.modelRouteDefaults,
  );

  const [searchDraft, setSearchDraft] = useState("");
  const searchQuery = useDeferredValue(searchDraft);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("updated");
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);

  const filteredSkills = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    let list = skills;
    if (query) {
      list = list.filter((skill) => {
        const haystack = [
          skill.name,
          skill.ai_analysis_summary ?? "",
          ...getSkillAnalysisCategories(skill),
        ]
          .join("\n")
          .toLowerCase();
        return haystack.includes(query);
      });
    }
    if (statusFilter === "analyzed") {
      list = list.filter((skill) => skill.ai_analyzed_at != null);
    } else if (statusFilter === "unanalyzed") {
      list = list.filter((skill) => skill.ai_analyzed_at == null);
    }
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "name") {
        return a.name.localeCompare(b.name, "zh");
      }
      if (sortBy === "analyzed") {
        return (b.ai_analyzed_at ?? 0) - (a.ai_analyzed_at ?? 0);
      }
      return b.updated_at - a.updated_at;
    });
    return sorted;
  }, [skills, searchQuery, statusFilter, sortBy]);

  const index = useMemo(
    () => buildSkillCategoryIndex(filteredSkills),
    [filteredSkills],
  );
  const aiConfig = useMemo(
    () =>
      getSkillAnalysisAIConfig({
        aiModels: aiModels ?? [],
        modelRouteDefaults,
      }),
    [aiModels, modelRouteDefaults],
  );
  const aiConfigured = Boolean(aiConfig);
  const hasFilters = Boolean(searchQuery.trim()) || statusFilter !== "all";

  const skillsById = useMemo(() => {
    const map = new Map<string, Skill>();
    for (const skill of skills) map.set(skill.id, skill);
    return map;
  }, [skills]);

  // Keep card callbacks stable across skills-array identity churn so the
  // memoized cards do not re-render for unrelated store writes.
  const skillsRef = useRef(skills);
  skillsRef.current = skills;
  const handleOpenSkill = useCallback(
    (skillId: string) => {
      onOpenSkill?.(skillId);
    },
    [onOpenSkill],
  );
  const handleEditSkill = useCallback((skillId: string) => {
    const skill = skillsRef.current.find((item) => item.id === skillId);
    if (skill) {
      setEditingSkill(skill);
    }
  }, []);

  const startAnalysis = (incremental: boolean) => {
    if (!aiConfig) return;
    void startCategoryAnalysis({ incremental, aiConfig }).catch(() => {
      // Error surface: analysis state resets in the store; the index view
      // shows the failure summary via lastAnalysisResult / progress state.
    });
  };

  const statusFilterLabels: Record<StatusFilter, string> = {
    all: t("skill.analysis.filterAll", "全部"),
    analyzed: t("skill.analysis.filterAnalyzed", "已分析"),
    unanalyzed: t("skill.analysis.filterUnanalyzed", "未分析"),
  };
  const sortOptions = [
    {
      value: "updated",
      label: t("skill.analysis.sortUpdated", "按更新时间"),
      labelText: t("skill.analysis.sortUpdated", "按更新时间"),
    },
    {
      value: "name",
      label: t("skill.analysis.sortName", "按名称"),
      labelText: t("skill.analysis.sortName", "按名称"),
    },
    {
      value: "analyzed",
      label: t("skill.analysis.sortAnalyzed", "按分析时间"),
      labelText: t("skill.analysis.sortAnalyzed", "按分析时间"),
    },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-shrink-0 flex-col gap-3 border-b border-border px-6 py-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <LibraryBigIcon className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">
              {t("skill.analysis.title", "技能索引")}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {isRunning ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void cancelCategoryAnalysis()}
              >
                <SquareIcon className="mr-1 h-3.5 w-3.5" />
                {t("skill.analysis.cancel", "取消分析")}
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    !aiConfigured ||
                    index.stats.unanalyzed + index.stats.analyzed === 0
                  }
                  onClick={() => startAnalysis(true)}
                >
                  <RefreshCwIcon className="mr-1 h-3.5 w-3.5" />
                  {t("skill.analysis.incremental", "增量分析")}
                </Button>
                <Button
                  size="sm"
                  disabled={!aiConfigured || skills.length === 0}
                  onClick={() => startAnalysis(false)}
                >
                  <PlayIcon className="mr-1 h-3.5 w-3.5" />
                  {t("skill.analysis.startFull", "开始分析")}
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 md:max-w-xs">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchDraft}
              placeholder={t(
                "skill.analysis.searchPlaceholder",
                "搜索技能、摘要或类别…",
              )}
              onChange={(event) => setSearchDraft(event.target.value)}
              className="pl-8"
              aria-label={t(
                "skill.analysis.searchPlaceholder",
                "搜索技能、摘要或类别…",
              )}
            />
          </div>
          <div
            className="flex items-center rounded-lg border border-border p-0.5"
            role="group"
            aria-label={t("skill.analysis.statusFilterLabel", "按分析状态筛选")}
          >
            {STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  statusFilter === status
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setStatusFilter(status)}
              >
                {statusFilterLabels[status]}
              </button>
            ))}
          </div>
          <div className="w-36">
            <Select
              value={sortBy}
              options={sortOptions}
              onChange={(value) => setSortBy(value as SortKey)}
              ariaLabel={t("skill.analysis.sortLabel", "排序方式")}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatChip
            label={t("skill.analysis.stats.total", "技能总数")}
            value={index.stats.total}
          />
          <StatChip
            label={t("skill.analysis.stats.analyzed", "已分析")}
            value={index.stats.analyzed}
          />
          <StatChip
            label={t("skill.analysis.stats.unanalyzed", "未分析")}
            value={index.stats.unanalyzed}
          />
          <StatChip
            label={t("skill.analysis.stats.categories", "类别数")}
            value={index.stats.categoryCount}
          />
          {aiConfigured && (
            <span
              className="rounded-full border border-border bg-background/60 px-2.5 py-1"
              data-testid="analysis-model-chip"
            >
              {t("skill.analysis.modelLabel", "分析模型")}：{" "}
              <span className="font-medium text-foreground">
                {aiConfig!.model}
              </span>
            </span>
          )}
        </div>

        {!aiConfigured && !isRunning && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {t(
              "skill.analysis.aiNotConfigured",
              "尚未配置可用的 AI 模型，请先在设置中配置模型后再运行分析。",
            )}
          </p>
        )}

        {isRunning && <AnalysisProgressIndicator />}

        {!isRunning &&
          lastAnalysisResult &&
          lastAnalysisResult.failed.length > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              {t("skill.analysis.failedCount", {
                defaultValue:
                  "上次分析有 {{count}} 个技能失败，可再次增量分析重试。",
                count: lastAnalysisResult.failed.length,
              })}
            </p>
          )}
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        {skills.length === 0 ? (
          <EmptyHint
            text={t(
              "skill.analysis.emptyLibrary",
              "暂无技能，先导入技能后再来生成索引吧。",
            )}
          />
        ) : filteredSkills.length === 0 ? (
          <EmptyHint
            text={t(
              "skill.analysis.noSearchMatches",
              "没有匹配的技能，试试调整搜索或筛选条件。",
            )}
          />
        ) : (
          <>
            {index.groups.map((group) => (
              <section key={group.category} className="mb-3">
                <div className="flex w-full items-center gap-2 rounded-lg px-3 py-2">
                  <button
                    type="button"
                    className="flex flex-1 items-center gap-2 text-left"
                    onClick={() =>
                      setExpandedCategory((prev) =>
                        prev === group.category ? null : group.category,
                      )
                    }
                  >
                    {hasFilters || expandedCategory === group.category ? (
                      <ChevronDownIcon className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="h-4 w-4 text-muted-foreground" />
                    )}
                    <TagIcon className="h-4 w-4 text-primary" />
                    <span className="text-base font-semibold">
                      {group.category}
                    </span>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      {group.count}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
                    onClick={() => setRenamingCategory(group.category)}
                    aria-label={t(
                      "skill.analysis.renameCategory",
                      "重命名类别",
                    )}
                  >
                    <PencilLineIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                {(hasFilters || expandedCategory === group.category) && (
                  <div className="mt-1 grid gap-2 pl-4 xl:grid-cols-2">
                    {group.skillIds.map((skillId) => {
                      const skill = skillsById.get(skillId);
                      if (!skill) return null;
                      return (
                        <SkillIndexCard
                          key={skillId}
                          skill={skill}
                          onOpen={handleOpenSkill}
                          onEdit={handleEditSkill}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            ))}

            {index.unanalyzedSkillIds.length > 0 && (
              <section className="mb-2 mt-5">
                <div className="flex items-center gap-2 px-3 py-2">
                  <TagIcon className="h-4 w-4 text-muted-foreground" />
                  <span className="text-base font-semibold text-muted-foreground">
                    {t("skill.analysis.unanalyzedGroup", "未分析")}
                  </span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                    {index.unanalyzedSkillIds.length}
                  </span>
                </div>
                <div className="mt-1 grid gap-2 pl-4 xl:grid-cols-2">
                  {index.unanalyzedSkillIds.map((skillId) => {
                    const skill = skillsById.get(skillId);
                    if (!skill) return null;
                    return (
                      <SkillIndexCard
                        key={skillId}
                        skill={skill}
                        onOpen={handleOpenSkill}
                        onEdit={handleEditSkill}
                      />
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {editingSkill && (
        <SkillCategoryEditModal
          skill={editingSkill}
          onClose={() => setEditingSkill(null)}
          onSave={async (categories) => {
            await setSkillAnalysis(editingSkill.id, {
              aiCategories: categories,
            });
            setEditingSkill(null);
          }}
        />
      )}

      {renamingCategory && (
        <CategoryRenameModal
          fromCategory={renamingCategory}
          existingCategories={index.groups.map((group) => group.category)}
          onClose={() => setRenamingCategory(null)}
          onSubmit={async (toCategory) => {
            await renameAnalysisCategory(renamingCategory, toCategory);
            setRenamingCategory(null);
          }}
        />
      )}
    </div>
  );
}

function StatChip({ label, value }: { label: string; value: number }) {
  return (
    <span className="rounded-full border border-border bg-background/60 px-2.5 py-1">
      <span className="font-medium text-foreground">{value}</span> {label}
    </span>
  );
}

function EmptyHint({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

/**
 * Isolated progress subscriber: analysis runs emit a progress event per
 * batch, and keeping that subscription out of the view body means only this
 * indicator re-renders while the card grid stays untouched.
 */
function AnalysisProgressIndicator() {
  const { t } = useTranslation();
  const analysisProgress = useSkillStore((state) => state.analysisProgress);
  const percent =
    analysisProgress.total > 0
      ? Math.round((analysisProgress.index / analysisProgress.total) * 100)
      : 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2Icon className="h-3 w-3 animate-spin" />
        {t("skill.analysis.progressLabel", {
          defaultValue: "正在分析 {{index}}/{{total}}：{{skills}}",
          index: analysisProgress.index,
          total: analysisProgress.total,
          skills: analysisProgress.skillNames.slice(0, 3).join("、"),
        })}
      </p>
    </div>
  );
}

let cardDateFormatter: Intl.DateTimeFormat | null = null;

function formatTimestamp(value: number): string {
  // Intl.DateTimeFormat construction is expensive enough to matter at
  // one-card-per-render scale; the system locale cannot change within a
  // process, so the formatter is created once and reused.
  if (cardDateFormatter === null) {
    try {
      cardDateFormatter = new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
      });
    } catch {
      return "";
    }
  }
  try {
    return cardDateFormatter.format(new Date(value));
  } catch {
    return "";
  }
}

export const SkillIndexCard = memo(function SkillCard({
  skill,
  onOpen,
  onEdit,
}: {
  skill: Skill;
  onOpen: (skillId: string) => void;
  onEdit: (skillId: string) => void;
}) {
  const { t } = useTranslation();
  const categories = getSkillAnalysisCategories(skill);
  const analyzed = skill.ai_analyzed_at != null;
  return (
    <div className="group rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary/40">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => onOpen(skill.id)}
        >
          <span
            className="block truncate text-[15px] font-medium group-hover:text-primary"
            title={skill.name}
          >
            {skill.name}
          </span>
        </button>
        <span className="flex-shrink-0 text-[11px] text-muted-foreground">
          {formatTimestamp(skill.updated_at)}
        </span>
        <button
          type="button"
          className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
          onClick={() => onEdit(skill.id)}
          aria-label={t("skill.analysis.editCategories", "编辑类别")}
        >
          <PencilLineIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="mt-1 line-clamp-2 min-h-[2.5em] text-sm text-muted-foreground">
        {skill.ai_analysis_summary || t("skill.analysis.noSummary", "暂无摘要")}
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        {analyzed ? (
          categories.map((category) => (
            <span
              key={category}
              className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary"
            >
              {category}
            </span>
          ))
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {t("skill.analysis.unanalyzedBadge", "未分析")}
          </span>
        )}
      </div>
    </div>
  );
});

function CategoryRenameModal({
  fromCategory,
  existingCategories,
  onClose,
  onSubmit,
}: {
  fromCategory: string;
  existingCategories: string[];
  onClose: () => void;
  onSubmit: (toCategory: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(fromCategory);
  const [saving, setSaving] = useState(false);
  const trimmed = value.trim();
  const isMerge =
    trimmed !== fromCategory && existingCategories.includes(trimmed);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t("skill.analysis.renameCategoryTitle", "重命名类别")}
      size="sm"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <Input
            value={value}
            autoFocus
            onChange={(event) => setValue(event.target.value)}
            aria-label={t("skill.analysis.renameCategory", "重命名类别")}
          />
          <p className="text-xs text-muted-foreground">
            {isMerge
              ? t(
                  "skill.analysis.mergeHint",
                  "目标类别已存在：两者将合并，重复归属会自动去重。",
                )
              : t("skill.analysis.renameHint", "将更新所有归属该类别的技能。")}
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t("common.cancel", "取消")}
          </Button>
          <Button
            size="sm"
            disabled={!trimmed || saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSubmit(trimmed);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? t("common.saving", "保存中…") : t("common.save", "保存")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
