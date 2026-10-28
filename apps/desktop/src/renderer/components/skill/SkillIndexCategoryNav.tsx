import { useState } from "react";
import type { TFunction } from "i18next";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  LibraryBigIcon,
  PencilLineIcon,
  RefreshCwIcon,
  TagIcon,
  TrashIcon,
} from "lucide-react";
import type {
  SkillCategoryIndex,
  SkillCategoryMajorNode,
} from "../../services/skill-category-index";

/** Nav key for the unanalyzed pseudo-group (never collides with categories). */
export const INDEX_NAV_UNANALYZED = "__unanalyzed__";
/** Nav key for the full library. */
export const INDEX_NAV_ALL = "__all__";

const DISTRIBUTION_LIMIT = 6;

interface SkillIndexCategoryNavProps {
  index: SkillCategoryIndex;
  hierarchy: SkillCategoryMajorNode[];
  selected: string;
  onSelect: (key: string) => void;
  onReanalyzeCategory: (category: string) => void;
  onRenameCategory: (category: string) => void;
  onDeleteCategory: (category: string) => void;
  actionDisabled: boolean;
  t: TFunction;
}

/**
 * Master side of the index management layout: scope navigation (all /
 * two-level category tree / unanalyzed) with per-node inline management,
 * plus a lightweight distribution chart aggregated by major (pure
 * width-percentage bars, no chart lib).
 */
export function SkillIndexCategoryNav({
  index,
  hierarchy,
  selected,
  onSelect,
  onReanalyzeCategory,
  onRenameCategory,
  onDeleteCategory,
  actionDisabled,
  t,
}: SkillIndexCategoryNavProps) {
  const [collapsedMajors, setCollapsedMajors] = useState<Set<string>>(
    new Set(),
  );
  const maxCount = hierarchy[0]?.count ?? 0;
  const expandableMajors = hierarchy.filter(
    (node) => node.minors.length > 0,
  );

  const toggleMajor = (major: string) => {
    setCollapsedMajors((previous) => {
      const next = new Set(previous);
      if (next.has(major)) {
        next.delete(major);
      } else {
        next.add(major);
      }
      return next;
    });
  };

  const collapseAll = () => {
    setCollapsedMajors(
      new Set(expandableMajors.map((node) => node.major)),
    );
  };
  const expandAll = () => setCollapsedMajors(new Set());

  return (
    <aside
      data-testid="skill-index-nav"
      aria-label={t("skill.analysis.navLabel", "类别导航")}
      className="flex h-full w-full flex-col overflow-y-auto border-r border-border px-3 py-4"
    >
      {expandableMajors.length > 0 && (
        <div className="mb-1 flex items-center justify-end gap-0.5">
          <NavActionButton
            label={t("skill.analysis.collapseAll", "全部收起")}
            onClick={collapseAll}
          >
            <ChevronsDownUpIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </NavActionButton>
          <NavActionButton
            label={t("skill.analysis.expandAll", "全部展开")}
            onClick={expandAll}
          >
            <ChevronsUpDownIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </NavActionButton>
        </div>
      )}
      <NavRow
        active={selected === INDEX_NAV_ALL}
        icon={<LibraryBigIcon className="h-4 w-4" aria-hidden="true" />}
        label={t("skill.analysis.navAll", "全部技能")}
        count={index.stats.total}
        onSelect={() => onSelect(INDEX_NAV_ALL)}
      />
      <div className="mt-1 space-y-0.5">
        {hierarchy.map((node) => {
          const collapsed = collapsedMajors.has(node.major);
          const hasMinors = node.minors.length > 0;
          return (
            <div key={node.major}>
              <NavRow
                active={selected === node.major}
                icon={<TagIcon className="h-4 w-4" aria-hidden="true" />}
                label={node.major}
                count={node.count}
                ariaExpanded={hasMinors ? !collapsed : undefined}
                onSelect={() => {
                  onSelect(node.major);
                  // Clicking the major's label toggles its subtree too, so
                  // expanding/collapsing never requires hitting the small
                  // chevron.
                  if (hasMinors) toggleMajor(node.major);
                }}
                chevron={
                  hasMinors ? (
                    <button
                      type="button"
                      aria-label={
                        collapsed
                          ? t("common.expand", "展开")
                          : t("common.collapse", "折叠")
                      }
                      aria-expanded={!collapsed}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleMajor(node.major);
                      }}
                      className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      {collapsed ? (
                        <ChevronRightIcon
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDownIcon
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ) : undefined
                }
                actions={
                  <>
                    <NavActionButton
                      label={t(
                        "skill.analysis.reanalyzeCategory",
                        "重析此类别",
                      )}
                      disabled={actionDisabled}
                      onClick={() => onReanalyzeCategory(node.major)}
                    >
                      <RefreshCwIcon
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    </NavActionButton>
                    <NavActionButton
                      label={t("skill.analysis.renameCategory", "重命名类别")}
                      onClick={() => onRenameCategory(node.major)}
                    >
                      <PencilLineIcon
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    </NavActionButton>
                    <NavActionButton
                      label={t("skill.analysis.deleteCategory", "删除类别")}
                      onClick={() => onDeleteCategory(node.major)}
                    >
                      <TrashIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    </NavActionButton>
                  </>
                }
              />
              {!collapsed &&
                node.minors.map((minorNode) => (
                  <div key={minorNode.path} className="pl-5">
                    <NavRow
                      compact
                      active={selected === minorNode.path}
                      label={minorNode.minor}
                      count={minorNode.count}
                      onSelect={() => onSelect(minorNode.path)}
                      actions={
                        <>
                          <NavActionButton
                            label={t(
                              "skill.analysis.reanalyzeCategory",
                              "重析此类别",
                            )}
                            disabled={actionDisabled}
                            onClick={() => onReanalyzeCategory(minorNode.path)}
                          >
                            <RefreshCwIcon
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          </NavActionButton>
                          <NavActionButton
                            label={t(
                              "skill.analysis.renameCategory",
                              "重命名类别",
                            )}
                            onClick={() => onRenameCategory(minorNode.path)}
                          >
                            <PencilLineIcon
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          </NavActionButton>
                          <NavActionButton
                            label={t(
                              "skill.analysis.deleteCategory",
                              "删除类别",
                            )}
                            onClick={() => onDeleteCategory(minorNode.path)}
                          >
                            <TrashIcon
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          </NavActionButton>
                        </>
                      }
                    />
                  </div>
                ))}
            </div>
          );
        })}
      </div>
      {index.unanalyzedSkillIds.length > 0 && (
        <div className="mt-1">
          <NavRow
            active={selected === INDEX_NAV_UNANALYZED}
            icon={<TagIcon className="h-4 w-4" aria-hidden="true" />}
            label={t("skill.analysis.unanalyzedGroup", "未分析")}
            count={index.unanalyzedSkillIds.length}
            muted
            onSelect={() => onSelect(INDEX_NAV_UNANALYZED)}
          />
        </div>
      )}

      {hierarchy.length > 0 && (
        <div className="mt-6 border-t border-border pt-4">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {t("skill.analysis.categoryDistribution", "类别分布")}
          </p>
          <div className="space-y-1.5">
            {hierarchy.slice(0, DISTRIBUTION_LIMIT).map((node) => (
              <div key={node.major} className="space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="truncate" title={node.major}>
                    {node.major}
                  </span>
                  <span className="shrink-0 tabular-nums">{node.count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary/60"
                    style={{
                      width:
                        maxCount > 0
                          ? `${Math.max(6, Math.round((node.count / maxCount) * 100))}%`
                          : "0%",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

function NavRow({
  active,
  icon,
  label,
  count,
  muted,
  compact,
  onSelect,
  actions,
  chevron,
  ariaExpanded,
}: {
  active: boolean;
  icon?: React.ReactNode;
  label: string;
  count: number;
  muted?: boolean;
  compact?: boolean;
  onSelect: () => void;
  actions?: React.ReactNode;
  chevron?: React.ReactNode;
  ariaExpanded?: boolean;
}) {
  return (
    <div
      className={`group/navrow relative flex items-center rounded-lg pr-1 transition-colors ${
        active
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:bg-accent hover:text-foreground"
      }`}
    >
      {chevron ? <span className="flex shrink-0 pl-1">{chevron}</span> : null}
      <button
        type="button"
        aria-pressed={active}
        aria-expanded={ariaExpanded}
        onClick={onSelect}
        className={`flex min-w-0 flex-1 items-center gap-1.5 px-2 text-left ${
          compact ? "py-1 text-[13px]" : "py-1.5 text-sm"
        }`}
      >
        {icon ? <span className="shrink-0">{icon}</span> : null}
        <span
          className={`min-w-0 flex-1 truncate ${muted && !active ? "" : "font-medium"}`}
          title={label}
        >
          {label}
        </span>
        <span className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[10px] tabular-nums">
          {count}
        </span>
      </button>
      {actions ? (
        // Out-of-flow hover actions: they must never reserve layout width,
        // otherwise category labels truncate even when the nav has room.
        <div className="absolute inset-y-0 right-0 z-10 hidden items-center gap-0.5 rounded-r-lg bg-gradient-to-l from-background via-background/95 to-transparent pl-4 pr-1 group-hover/navrow:flex focus-within:flex">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

function NavActionButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
    >
      {children}
    </button>
  );
}
