import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useTranslation } from "react-i18next";
import {
  LibraryBigIcon,
  Loader2Icon,
  PencilLineIcon,
  PlayIcon,
  RefreshCwIcon,
  SearchIcon,
  SquareIcon,
} from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { useSkillStore } from "../../stores/skill.store";
import { useUIStore } from "../../stores/ui.store";
import {
  SKILL_INDEX_NAV_WIDTH_DEFAULT,
  SKILL_INDEX_NAV_WIDTH_MAX,
  SKILL_INDEX_NAV_WIDTH_MIN,
} from "../../stores/ui.store";
import {
  buildSkillCategoryHierarchy,
  buildSkillCategoryIndex,
  getSkillAnalysisCategories,
} from "../../services/skill-category-index";
import {
  matchesCategoryScope,
} from "@agentshub/shared/utils/skill-category-path";
import { removeCategoryScopeInCategories } from "../../services/skill-category-batch";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { ColumnResizer } from "../ui/ColumnResizer";
import { Modal } from "../ui";
import { SkillCategoryEditModal } from "./SkillCategoryEditModal";
import {
  INDEX_NAV_ALL,
  INDEX_NAV_UNANALYZED,
  SkillIndexCategoryNav,
} from "./SkillIndexCategoryNav";
import { SkillIndexBatchBar } from "./SkillIndexBatchBar";
import { useSkillIndexManagement } from "./useSkillIndexManagement";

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
  const skillIndexNavWidth = useUIStore(
    (state) => state.skillIndexNavWidth,
  );
  const setSkillIndexNavWidth = useUIStore(
    (state) => state.setSkillIndexNavWidth,
  );

  const {
    aiConfig,
    analysisRunning,
    batchAddCategory,
    batchBusy,
    batchRemoveCategory,
    batchRemoveCategoryScope,
    renameCategoryMajor,
    reanalyzeSkillIds,
  } = useSkillIndexManagement({ t });
  const aiConfigured = Boolean(aiConfig);

  const [searchDraft, setSearchDraft] = useState("");
  const searchQuery = useDeferredValue(searchDraft);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("updated");
  const [navSelection, setNavSelection] = useState<string>(INDEX_NAV_ALL);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);
  const [pendingCategoryAction, setPendingCategoryAction] = useState<{
    kind: "delete" | "reanalyze";
    category: string;
    count: number;
  } | null>(null);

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
  const hierarchy = useMemo(
    () => buildSkillCategoryHierarchy(index),
    [index],
  );
  const coverage =
    index.stats.total > 0
      ? Math.round((index.stats.analyzed / index.stats.total) * 100)
      : 0;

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
  const handleReanalyzeSkill = useCallback(
    (skillId: string) => {
      void reanalyzeSkillIds([skillId]);
    },
    [reanalyzeSkillIds],
  );

  const skillsById = useMemo(() => {
    const map = new Map<string, Skill>();
    for (const skill of skills) map.set(skill.id, skill);
    return map;
  }, [skills]);

  const scopedSkills = useMemo(() => {
    if (navSelection === INDEX_NAV_ALL) return filteredSkills;
    if (navSelection === INDEX_NAV_UNANALYZED) {
      return filteredSkills.filter((skill) =>
        index.unanalyzedSkillIds.includes(skill.id),
      );
    }
    return filteredSkills.filter((skill) =>
      matchesCategoryScope(getSkillAnalysisCategories(skill), navSelection),
    );
  }, [filteredSkills, index.unanalyzedSkillIds, navSelection]);

  // A hierarchy node lookup shared by the confirm flows: the scope is either
  // a major name or a full minor path.
  const resolveScopeNode = useCallback(
    (scope: string) => {
      const majorNode = hierarchy.find((node) => node.major === scope);
      if (majorNode) return majorNode;
      for (const node of hierarchy) {
        const minorNode = node.minors.find((item) => item.path === scope);
        if (minorNode) return minorNode;
      }
      return null;
    },
    [hierarchy],
  );

  // Drop stale selections so batch actions only ever see in-scope skills.
  useEffect(() => {
    setSelectedIds((previous) => {
      const scoped = new Set(scopedSkills.map((skill) => skill.id));
      const next = new Set(
        [...previous].filter((id) => scoped.has(id)),
      );
      return next.size === previous.size ? previous : next;
    });
  }, [scopedSkills]);

  const handleSelectNav = useCallback((key: string) => {
    setNavSelection(key);
    setSelectedIds(new Set());
  }, []);

  const handleToggleSelect = useCallback((skillId: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(skillId)) {
        next.delete(skillId);
      } else {
        next.add(skillId);
      }
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    setSelectedIds(new Set(scopedSkills.map((skill) => skill.id)));
  }, [scopedSkills]);

  const selectedSkillIds = useMemo(
    () => scopedSkills.map((skill) => skill.id).filter((id) => selectedIds.has(id)),
    [scopedSkills, selectedIds],
  );

  const handleBatchAdd = useCallback(
    (category: string) => {
      void batchAddCategory(selectedSkillIds, category);
    },
    [batchAddCategory, selectedSkillIds],
  );
  const handleBatchRemove = useCallback(
    (category: string) => {
      void batchRemoveCategory(selectedSkillIds, category).then((summary) => {
        if (summary && summary.updated > 0 && navSelection === category) {
          // The scope disappeared under the current selection.
          setNavSelection(INDEX_NAV_ALL);
        }
      });
    },
    [batchRemoveCategory, navSelection, selectedSkillIds],
  );
  const handleReanalyzeSelected = useCallback(() => {
    void reanalyzeSkillIds(selectedSkillIds);
  }, [reanalyzeSkillIds, selectedSkillIds]);

  const handleDeleteCategory = useCallback(
    (category: string) => {
      setPendingCategoryAction({
        category,
        count: resolveScopeNode(category)?.count ?? 0,
        kind: "delete",
      });
    },
    [resolveScopeNode],
  );
  const handleReanalyzeCategory = useCallback(
    (category: string) => {
      setPendingCategoryAction({
        category,
        count: resolveScopeNode(category)?.count ?? 0,
        kind: "reanalyze",
      });
    },
    [resolveScopeNode],
  );
  const confirmPendingCategoryAction = useCallback(() => {
    if (!pendingCategoryAction) return;
    const scope = pendingCategoryAction.category;
    const skillIds = resolveScopeNode(scope)?.skillIds ?? [];
    if (
      pendingCategoryAction.kind === "delete" &&
      matchesCategoryScope([navSelection], scope)
    ) {
      // The scope disappeared under the current selection.
      setNavSelection(INDEX_NAV_ALL);
    }
    setPendingCategoryAction(null);
    if (pendingCategoryAction.kind === "delete") {
      void batchRemoveCategoryScope(skillIds, scope);
    } else {
      void reanalyzeSkillIds(skillIds);
    }
  }, [
    batchRemoveCategoryScope,
    navSelection,
    pendingCategoryAction,
    reanalyzeSkillIds,
    resolveScopeNode,
  ]);
  const handleRenameCategorySubmit = useCallback(
    async (toCategory: string) => {
      if (!renamingCategory) return;
      const majorNode = hierarchy.find(
        (node) => node.major === renamingCategory,
      );
      if (majorNode && majorNode.minors.length > 0) {
        // A major with minors: rewrite the whole subtree via the batch
        // service (existing per-skill IPC); merges into the target major.
        await renameCategoryMajor(
          majorNode.skillIds,
          renamingCategory,
          toCategory,
        );
        if (matchesCategoryScope([navSelection], renamingCategory)) {
          setNavSelection((previous) =>
            previous === renamingCategory
              ? toCategory
              : `${toCategory}${previous.slice(renamingCategory.length)}`,
          );
        }
      } else {
        await renameAnalysisCategory(renamingCategory, toCategory);
      }
      setRenamingCategory(null);
    },
    [
      hierarchy,
      navSelection,
      renameAnalysisCategory,
      renameCategoryMajor,
      renamingCategory,
    ],
  );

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

        <CoverageBar coverage={coverage} t={t} />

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

      <div className="flex flex-1 overflow-hidden">
        <div
          className="relative h-full w-[var(--skill-index-nav-width)] shrink-0"
          style={
            {
              "--skill-index-nav-width": `${skillIndexNavWidth}px`,
            } as CSSProperties
          }
        >
          <SkillIndexCategoryNav
            index={index}
            hierarchy={hierarchy}
            selected={navSelection}
            onSelect={handleSelectNav}
            onReanalyzeCategory={handleReanalyzeCategory}
            onRenameCategory={setRenamingCategory}
            onDeleteCategory={handleDeleteCategory}
            actionDisabled={isRunning || batchBusy}
            t={t}
          />
          {/* ColumnResizer must sit in an absolutely-positioned flex wrapper:
              its own `relative` class would otherwise win over an injected
              `absolute` and collapse the handle to zero height (same
              pattern as SidebarOverlays / PromptWorkspaceCardRoute). */}
          <div className="absolute inset-y-0 -right-1 z-10 flex">
            <ColumnResizer
              currentWidth={skillIndexNavWidth}
              min={SKILL_INDEX_NAV_WIDTH_MIN}
              max={SKILL_INDEX_NAV_WIDTH_MAX}
              defaultWidth={SKILL_INDEX_NAV_WIDTH_DEFAULT}
              onResize={setSkillIndexNavWidth}
              ariaLabel={t("skill.analysis.navWidthLabel", "调整类别导航宽度")}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <SkillIndexBatchBar
            selectedCount={selectedSkillIds.length}
            visibleCount={scopedSkills.length}
            categories={index.groups.map((group) => group.category)}
            busy={batchBusy}
            analysisRunning={isRunning}
            aiConfigured={aiConfigured}
            onAddToCategory={handleBatchAdd}
            onRemoveFromCategory={handleBatchRemove}
            onReanalyzeSelected={handleReanalyzeSelected}
            onSelectAll={handleSelectAll}
            onClearSelection={() => setSelectedIds(new Set())}
            t={t}
          />

          {skills.length === 0 ? (
            <EmptyHint
              text={t(
                "skill.analysis.emptyLibrary",
                "暂无技能，先导入技能后再来生成索引吧。",
              )}
            />
          ) : scopedSkills.length === 0 ? (
            <EmptyHint
              text={t(
                "skill.analysis.noSearchMatches",
                "没有匹配的技能，试试调整搜索或筛选条件。",
              )}
            />
          ) : (
            <div className="grid gap-2 xl:grid-cols-2 2xl:grid-cols-3">
              {scopedSkills.map((skill) => (
                <SkillIndexCard
                  key={skill.id}
                  skill={skill}
                  onOpen={handleOpenSkill}
                  onEdit={handleEditSkill}
                  selected={selectedIds.has(skill.id)}
                  onToggleSelect={handleToggleSelect}
                  onReanalyze={handleReanalyzeSkill}
                  reanalyzeDisabled={analysisRunning || batchBusy || !aiConfigured}
                />
              ))}
            </div>
          )}
        </div>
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
          onSubmit={handleRenameCategorySubmit}
        />
      )}

      {pendingCategoryAction && (
        <CategoryActionConfirmModal
          action={pendingCategoryAction}
          onClose={() => setPendingCategoryAction(null)}
          onConfirm={confirmPendingCategoryAction}
        />
      )}
    </div>
  );
}

function CoverageBar({
  coverage,
  t,
}: {
  coverage: number;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 text-xs text-muted-foreground">
        {t("skill.analysis.coverageRate", "分析覆盖率")}
      </span>
      <div className="h-1.5 w-40 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${coverage}%` }}
        />
      </div>
      <span className="text-xs font-medium tabular-nums text-foreground">
        {coverage}%
      </span>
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
  selected,
  onToggleSelect,
  onReanalyze,
  reanalyzeDisabled,
}: {
  skill: Skill;
  onOpen: (skillId: string) => void;
  onEdit: (skillId: string) => void;
  selected: boolean;
  onToggleSelect: (skillId: string) => void;
  onReanalyze: (skillId: string) => void;
  reanalyzeDisabled: boolean;
}) {
  const { t } = useTranslation();
  const categories = getSkillAnalysisCategories(skill);
  const analyzed = skill.ai_analyzed_at != null;
  return (
    <div
      className={`group rounded-xl border bg-card p-3 transition-colors hover:border-primary/40 ${
        selected ? "border-primary/60 bg-primary/5" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <input
          type="checkbox"
          className="mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
          checked={selected}
          onChange={() => onToggleSelect(skill.id)}
          aria-label={t("skill.analysis.selectSkill", "选择技能")}
        />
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
          className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onReanalyze(skill.id)}
          disabled={reanalyzeDisabled}
          aria-label={t("skill.analysis.reanalyzeSkill", "重新分析")}
          title={t("skill.analysis.reanalyzeSkill", "重新分析")}
        >
          <RefreshCwIcon className="h-3.5 w-3.5" />
        </button>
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

function CategoryActionConfirmModal({
  action,
  onClose,
  onConfirm,
}: {
  action: { kind: "delete" | "reanalyze"; category: string; count: number };
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const title =
    action.kind === "delete"
      ? t("skill.analysis.deleteCategoryTitle", "删除类别")
      : t("skill.analysis.reanalyzeCategoryTitle", "重析此类别");
  const hint =
    action.kind === "delete"
      ? t(
          "skill.analysis.deleteCategoryHint",
          "将把 {{count}} 个技能移出「{{category}}」，技能本身不受影响。",
          { count: action.count, category: action.category },
        )
      : t(
          "skill.analysis.reanalyzeCategoryHint",
          "将对「{{category}}」的 {{count}} 个技能重新运行 AI 分析，消耗分析模型用量。",
          { count: action.count, category: action.category },
        );
  return (
    <Modal isOpen onClose={onClose} title={title} size="sm">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{hint}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t("common.cancel", "取消")}
          </Button>
          <Button size="sm" onClick={onConfirm}>
            {t("common.confirm", "确认")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
