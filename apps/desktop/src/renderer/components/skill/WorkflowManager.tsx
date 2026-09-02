import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  DownloadIcon,
  Loader2Icon,
  PencilLineIcon,
  PlusIcon,
  TrashIcon,
  WorkflowIcon,
  XIcon,
} from "lucide-react";
import type { Skill, WorkflowStepInput } from "@agentshub/shared/types";

import { useSkillStore } from "../../stores/skill.store";
import { useWorkflowStore } from "../../stores/workflow.store";
import {
  buildWorkflowPlaybook,
  summarizeWorkflow,
} from "../../services/workflow-export";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

interface WorkflowDraftStep extends WorkflowStepInput {
  localKey: string;
}

interface WorkflowDraft {
  name: string;
  description: string;
  iconEmoji: string;
  steps: WorkflowDraftStep[];
}

const MAX_STEPS = 200;
let draftStepCounter = 0;
const nextDraftKey = () => `step-${++draftStepCounter}-${Date.now()}`;

export function WorkflowManager() {
  const { t } = useTranslation();
  const workflows = useWorkflowStore((state) => state.workflows);
  const isLoading = useWorkflowStore((state) => state.isLoading);
  const selectedWorkflowId = useWorkflowStore(
    (state) => state.selectedWorkflowId,
  );
  const selectWorkflow = useWorkflowStore((state) => state.selectWorkflow);
  const loadWorkflows = useWorkflowStore((state) => state.loadWorkflows);
  const createWorkflow = useWorkflowStore((state) => state.createWorkflow);
  const deleteWorkflow = useWorkflowStore((state) => state.deleteWorkflow);
  const skills = useSkillStore((state) => state.skills);

  useEffect(() => {
    void loadWorkflows({ preferCache: true });
  }, [loadWorkflows]);

  const selectedWorkflow = useMemo(
    () =>
      workflows.find((workflow) => workflow.id === selectedWorkflowId) ?? null,
    [selectedWorkflowId, workflows],
  );

  if (selectedWorkflow) {
    return (
      <WorkflowEditor
        workflowId={selectedWorkflow.id}
        onBack={() => {
          selectWorkflow(null);
          void loadWorkflows();
        }}
      />
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-shrink-0 items-center justify-between border-b border-border px-6 py-4">
        <div className="flex items-center gap-2">
          <WorkflowIcon className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">
            {t("skill.workflow.title", "技能工作流")}
          </h2>
        </div>
        <Button
          size="sm"
          disabled={isLoading}
          onClick={async () => {
            const created = await createWorkflow({
              name: t("skill.workflow.defaultName", {
                defaultValue: "新工作流 {{count}}",
                count: workflows.length + 1,
              }),
            });
            if (created) selectWorkflow(created.id);
          }}
        >
          <PlusIcon className="mr-1 h-3.5 w-3.5" />
          {t("skill.workflow.create", "新建工作流")}
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        {workflows.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {t(
              "skill.workflow.emptyHint",
              "还没有工作流。点击「新建工作流」，把技能按顺序串成你自己的流程。",
            )}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {workflows.map((workflow) => (
              <div
                key={workflow.id}
                className="group rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    className="flex-1 text-left"
                    onClick={() => selectWorkflow(workflow.id)}
                  >
                    <p className="font-medium">
                      {workflow.iconEmoji ? `${workflow.iconEmoji} ` : ""}
                      {workflow.name}
                    </p>
                    {workflow.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {workflow.description}
                      </p>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      {summarizeWorkflow(workflow)}
                    </p>
                  </button>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
                      onClick={() => selectWorkflow(workflow.id)}
                      aria-label={t("skill.workflow.edit", "编辑")}
                    >
                      <PencilLineIcon className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                      onClick={() => void deleteWorkflow(workflow.id)}
                      aria-label={t("skill.workflow.delete", "删除工作流")}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function WorkflowEditor({
  workflowId,
  onBack,
}: {
  workflowId: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const workflows = useWorkflowStore((state) => state.workflows);
  const updateWorkflow = useWorkflowStore((state) => state.updateWorkflow);
  const saveWorkflowSteps = useWorkflowStore(
    (state) => state.saveWorkflowSteps,
  );
  const skills = useSkillStore((state) => state.skills);
  const workflow = workflows.find((item) => item.id === workflowId);

  const [draft, setDraft] = useState<WorkflowDraft | null>(workflow ? {
    name: workflow.name,
    description: workflow.description ?? "",
    iconEmoji: workflow.iconEmoji ?? "",
    steps: workflow.steps.map((step) => ({
      localKey: nextDraftKey(),
      skillId: step.skillId,
      skillName: step.skillName,
      note: step.note ?? "",
    })),
  } : null);
  const [saving, setSaving] = useState(false);
  const [pickerFor, setPickerFor] = useState<string | null>(null);

  const skillsById = useMemo(() => {
    const map = new Map<string, Skill>();
    for (const skill of skills) map.set(skill.id, skill);
    return map;
  }, [skills]);

  if (!workflow || !draft) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {t("skill.workflow.notFound", "工作流不存在或已被删除。")}
      </div>
    );
  }

  const patchDraft = (patch: Partial<WorkflowDraft>) =>
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));

  const patchStep = (key: string, patch: Partial<WorkflowDraftStep>) =>
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            steps: prev.steps.map((step) =>
              step.localKey === key ? { ...step, ...patch } : step,
            ),
          }
        : prev,
    );

  const moveStep = (index: number, direction: -1 | 1) =>
    setDraft((prev) => {
      if (!prev) return prev;
      const target = index + direction;
      if (target < 0 || target >= prev.steps.length) return prev;
      const steps = [...prev.steps];
      [steps[index], steps[target]] = [steps[target], steps[index]];
      return { ...prev, steps };
    });

  const removeStep = (key: string) =>
    setDraft((prev) =>
      prev
        ? { ...prev, steps: prev.steps.filter((step) => step.localKey !== key) }
        : prev,
    );

  const addStep = () =>
    setDraft((prev) => {
      if (!prev || prev.steps.length >= MAX_STEPS) return prev;
      return {
        ...prev,
        steps: [
          ...prev.steps,
          { localKey: nextDraftKey(), skillId: null, skillName: "", note: "" },
        ],
      };
    });

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateWorkflow(workflowId, {
        name: draft.name,
        description: draft.description || null,
        iconEmoji: draft.iconEmoji || null,
      });
      await saveWorkflowSteps(workflowId, {
        steps: draft.steps.map((step) => ({
          skillId: step.skillId,
          skillName: step.skillName,
          note: step.note || null,
        })),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    const markdown = buildWorkflowPlaybook(
      { ...workflow, name: draft.name, description: draft.description || null, iconEmoji: draft.iconEmoji || null },
      skillsById,
    );
    await navigator.clipboard.writeText(markdown);
  };

  const handleDownload = () => {
    const markdown = buildWorkflowPlaybook(
      { ...workflow, name: draft.name, description: draft.description || null, iconEmoji: draft.iconEmoji || null },
      skillsById,
    );
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${draft.name || "workflow"}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-border px-6 py-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack}>
            {t("skill.workflow.back", "返回")}
          </Button>
          <h2 className="text-lg font-semibold">
            {t("skill.workflow.editorTitle", "编辑工作流")}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void handleCopy()}>
            <CopyIcon className="mr-1 h-3.5 w-3.5" />
            {t("skill.workflow.copyScript", "复制剧本")}
          </Button>
          <Button variant="ghost" size="sm" onClick={handleDownload}>
            <DownloadIcon className="mr-1 h-3.5 w-3.5" />
            {t("skill.workflow.downloadScript", "下载 .md")}
          </Button>
          <Button
            size="sm"
            disabled={saving || !draft.name.trim()}
            onClick={() => void handleSave()}
          >
            {saving && <Loader2Icon className="mr-1 h-3.5 w-3.5 animate-spin" />}
            {saving ? t("skill.workflow.saving", "保存中…") : t("skill.workflow.save", "保存")}
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_2fr]">
          <Input
            label={t("skill.workflow.nameLabel", "名称")}
            value={draft.name}
            onChange={(event) => patchDraft({ name: event.target.value })}
          />
          <Input
            label={t("skill.workflow.descriptionLabel", "描述")}
            value={draft.description}
            onChange={(event) => patchDraft({ description: event.target.value })}
          />
        </div>

        <div className="flex flex-col gap-2">
          {draft.steps.map((step, index) => {
            const missing = Boolean(step.skillId) && !skillsById.has(step.skillId!);
            const skill = step.skillId ? skillsById.get(step.skillId) : undefined;
            return (
              <div
                key={step.localKey}
                className={`rounded-xl border p-3 ${
                  missing
                    ? "border-amber-500/50 bg-amber-500/5"
                    : "border-border bg-card"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">
                    {index + 1}
                  </span>
                  <button
                    type="button"
                    className="flex-1 truncate text-left text-sm font-medium hover:text-primary"
                    onClick={() => setPickerFor(step.localKey)}
                  >
                    {step.skillName || t("skill.workflow.unselectedSkill", "未选择技能")}
                    {missing && (
                      <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">
                        {t("skill.workflow.missingSkill", "技能已缺失，请替换")}
                      </span>
                    )}
                    {skill?.ai_analysis_summary && !missing && (
                      <span className="ml-2 hidden text-xs text-muted-foreground lg:inline">
                        {skill.ai_analysis_summary}
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-40"
                      disabled={index === 0}
                      onClick={() => moveStep(index, -1)}
                      aria-label={t("skill.workflow.moveUp", "上移")}
                    >
                      <ArrowUpIcon className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-40"
                      disabled={index === draft.steps.length - 1}
                      onClick={() => moveStep(index, 1)}
                      aria-label={t("skill.workflow.moveDown", "下移")}
                    >
                      <ArrowDownIcon className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                      onClick={() => removeStep(step.localKey)}
                      aria-label={t("skill.workflow.removeStep", "删除步骤")}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {(pickerFor === step.localKey || missing) && (
                  <div className="mt-2">
                    <SkillPicker
                      skills={skills}
                      onPick={(skill) => {
                        patchStep(step.localKey, {
                          skillId: skill.id,
                          skillName: skill.name,
                        });
                        setPickerFor(null);
                      }}
                      onClose={() => setPickerFor(null)}
                    />
                  </div>
                )}
                <Input
                  className="mt-2"
                  value={step.note ?? ""}
                  placeholder={t(
                    "skill.workflow.notePlaceholder",
                    "输入/输出约定（可选），如：输入主题，输出 800 字初稿",
                  )}
                  onChange={(event) =>
                    patchStep(step.localKey, { note: event.target.value })
                  }
                />
              </div>
            );
          })}
        </div>

        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          disabled={draft.steps.length >= MAX_STEPS}
          onClick={addStep}
        >
          <PlusIcon className="mr-1 h-3.5 w-3.5" />
          {t("skill.workflow.addStep", "添加步骤")}
        </Button>
      </div>
    </div>
  );
}

function SkillPicker({
  skills,
  onPick,
  onClose,
}: {
  skills: Skill[];
  onPick: (skill: Skill) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const pool = normalized
      ? skills.filter((skill) =>
          skill.name.toLowerCase().includes(normalized),
        )
      : skills;
    return pool.slice(0, 8);
  }, [query, skills]);

  return (
    <div className="rounded-lg border border-border bg-background p-2">
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          value={query}
          placeholder={t("skill.workflow.searchPlaceholder", "搜索技能…")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose();
          }}
        />
        <button
          type="button"
          className="rounded p-1 text-muted-foreground hover:bg-muted"
          onClick={onClose}
          aria-label={t("common.close", "关闭")}
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-1 max-h-40 overflow-y-auto">
        {matches.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            {t("skill.workflow.noSkillMatch", "没有匹配的技能")}
          </p>
        ) : (
          matches.map((skill) => (
            <button
              key={skill.id}
              type="button"
              className="block w-full truncate rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
              onClick={() => onPick(skill)}
              title={skill.name}
            >
              {skill.name}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
