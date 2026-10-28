import { useState } from "react";
import { useTranslation } from "react-i18next";
import { XIcon } from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { getSkillAnalysisCategories, isSkillAnalyzed } from "../../services/skill-category-index";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Modal } from "../ui";

export const SKILL_ANALYSIS_MAX_CATEGORIES_UI = 6;

/**
 * Editable category chips for one skill's AI analysis, shared by the index
 * view and the detail-page analysis tab. Saving goes through the caller so
 * both surfaces reuse the same persistence path.
 */
export function SkillCategoryEditModal({
  skill,
  onClose,
  onSave,
}: {
  skill: Skill;
  onClose: () => void;
  onSave: (categories: string[]) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [categories, setCategories] = useState<string[]>(
    getSkillAnalysisCategories(skill),
  );
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const analyzed = isSkillAnalyzed(skill);

  const addDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || categories.includes(trimmed)) {
      setDraft("");
      return;
    }
    if (categories.length >= SKILL_ANALYSIS_MAX_CATEGORIES_UI) return;
    setCategories((prev) => [...prev, trimmed]);
    setDraft("");
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t("skill.analysis.editCategoriesTitle", {
        defaultValue: "编辑「{{name}}」的类别",
        name: skill.name,
      })}
      size="sm"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            {t("skill.analysis.editCategoriesHint", {
              defaultValue: "最多 {{max}} 个类别，回车添加。{{state}}",
              max: SKILL_ANALYSIS_MAX_CATEGORIES_UI,
              state: analyzed
                ? ""
                : t("skill.analysis.notAnalyzedHint", "该技能尚未分析过。"),
            })}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((category) => (
              <span
                key={category}
                className="flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary"
              >
                {category}
                <button
                  type="button"
                  onClick={() =>
                    setCategories((prev) => prev.filter((c) => c !== category))
                  }
                  aria-label={t("skill.analysis.removeCategory", {
                    defaultValue: "移除类别 {{category}}",
                    category,
                  })}
                >
                  <XIcon className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <Input
            value={draft}
            placeholder={t(
              "skill.analysis.categoryInputPlaceholder",
              "输入类别名，如：写作 或 写作/博客",
            )}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addDraft();
              }
            }}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t("common.cancel", "取消")}
          </Button>
          <Button
            size="sm"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(categories);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving
              ? t("common.saving", "保存中…")
              : t("common.save", "保存")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
