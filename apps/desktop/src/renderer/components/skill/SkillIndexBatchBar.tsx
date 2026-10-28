import { useState } from "react";
import type { TFunction } from "i18next";
import { PlayIcon, RefreshCwIcon, XIcon } from "lucide-react";

import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Modal } from "../ui";

interface SkillIndexBatchBarProps {
  selectedCount: number;
  visibleCount: number;
  categories: string[];
  busy: boolean;
  analysisRunning: boolean;
  aiConfigured: boolean;
  onAddToCategory: (category: string) => void;
  onRemoveFromCategory: (category: string) => void;
  onReanalyzeSelected: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  t: TFunction;
}

/**
 * Toolbar shown when at least one index card is selected. Category writes go
 * through the per-skill IPC loop in useSkillIndexManagement; re-analysis
 * needs an explicit confirm because it consumes AI quota.
 */
export function SkillIndexBatchBar({
  selectedCount,
  visibleCount,
  categories,
  busy,
  analysisRunning,
  aiConfigured,
  onAddToCategory,
  onRemoveFromCategory,
  onReanalyzeSelected,
  onSelectAll,
  onClearSelection,
  t,
}: SkillIndexBatchBarProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [addValue, setAddValue] = useState("");
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeValue, setRemoveValue] = useState("");
  const [confirmReanalyzeOpen, setConfirmReanalyzeOpen] = useState(false);

  if (selectedCount === 0) return null;

  const closeAdd = () => {
    setAddOpen(false);
    setAddValue("");
  };
  const closeRemove = () => {
    setRemoveOpen(false);
    setRemoveValue("");
  };

  return (
    <div
      data-testid="skill-index-batch-bar"
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2"
    >
      <span className="text-sm font-medium text-foreground">
        {t("skill.analysis.batchSelectedCount", "已选 {{count}} 项", {
          count: selectedCount,
        })}
      </span>
      <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onSelectAll}>
          {t("skill.analysis.selectAll", "全选")}
          {visibleCount > selectedCount ? ` (${visibleCount})` : ""}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => setAddOpen(true)}
        >
          {t("skill.analysis.batchAdd", "添加到类别")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || categories.length === 0}
          onClick={() => setRemoveOpen(true)}
        >
          {t("skill.analysis.batchRemove", "从类别移除")}
        </Button>
        <Button
          size="sm"
          disabled={busy || analysisRunning || !aiConfigured}
          onClick={() => setConfirmReanalyzeOpen(true)}
        >
          <PlayIcon className="mr-1 h-3.5 w-3.5" />
          {t("skill.analysis.batchReanalyze", "重新分析所选")}
        </Button>
        <button
          type="button"
          aria-label={t("skill.analysis.batchClearSelection", "清除选择")}
          title={t("skill.analysis.batchClearSelection", "清除选择")}
          onClick={onClearSelection}
          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <XIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <Modal
        isOpen={addOpen}
        onClose={closeAdd}
        title={t("skill.analysis.batchAddTitle", "添加到类别")}
        size="sm"
      >
        <div className="flex flex-col gap-4">
          <Input
            value={addValue}
            autoFocus
            list="skill-index-existing-categories"
            onChange={(event) => setAddValue(event.target.value)}
            placeholder={t("skill.analysis.categoryInputPlaceholder", "输入类别名，如：写作")}
            aria-label={t(
              "skill.analysis.categoryInputPlaceholder",
              "输入类别名，如：写作",
            )}
          />
          <datalist id="skill-index-existing-categories">
            {categories.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={closeAdd}>
              {t("common.cancel", "取消")}
            </Button>
            <Button
              size="sm"
              disabled={busy || addValue.trim().length === 0}
              onClick={() => {
                onAddToCategory(addValue.trim());
                closeAdd();
              }}
            >
              {t("common.confirm", "确认")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={removeOpen}
        onClose={closeRemove}
        title={t("skill.analysis.batchRemoveTitle", "从类别移除")}
        size="sm"
      >
        <div className="flex flex-col gap-4">
          <div className="w-64">
            <Select
              value={removeValue}
              options={categories.map((category) => ({
                value: category,
                label: category,
                labelText: category,
              }))}
              onChange={setRemoveValue}
              ariaLabel={t(
                "skill.analysis.removeCategorySelectLabel",
                "选择要移除的类别",
              )}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={closeRemove}>
              {t("common.cancel", "取消")}
            </Button>
            <Button
              size="sm"
              disabled={busy || removeValue.length === 0}
              onClick={() => {
                onRemoveFromCategory(removeValue);
                closeRemove();
              }}
            >
              {t("common.confirm", "确认")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={confirmReanalyzeOpen}
        onClose={() => setConfirmReanalyzeOpen(false)}
        title={t("skill.analysis.reanalyzeSelectedTitle", "重新分析所选")}
        size="sm"
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {t(
              "skill.analysis.reanalyzeSelectedHint",
              "将对所选 {{count}} 个技能重新运行 AI 分析，消耗分析模型用量。",
              { count: selectedCount },
            )}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmReanalyzeOpen(false)}
            >
              {t("common.cancel", "取消")}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setConfirmReanalyzeOpen(false);
                onReanalyzeSelected();
              }}
            >
              <RefreshCwIcon className="mr-1 h-3.5 w-3.5" />
              {t("common.confirm", "确认")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
