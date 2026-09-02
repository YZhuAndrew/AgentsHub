import type { Skill, SkillWorkflow } from "@agentshub/shared/types";

/**
 * Build a Markdown playbook from a skill workflow: an overview followed by
 * one section per step with the skill snapshot, availability marker, and
 * the user-authored input/output convention. Pure and deterministic so it
 * can be unit-tested and reused by copy/save actions.
 */

const MISSING_SKILL_MARK = "⚠️ 已缺失";

function escapeTableCell(value: string): string {
  // Table cells only exist in the overview table; keep pipes escaped.
  return value.replace(/\|/g, "\\|");
}

export function buildWorkflowPlaybook(
  workflow: SkillWorkflow,
  skillsById?: Map<string, Skill> | null,
): string {
  const lines: string[] = [];
  const icon = workflow.iconEmoji ? `${workflow.iconEmoji} ` : "";
  lines.push(`# ${icon}${workflow.name}`, "");
  if (workflow.description) {
    lines.push(`> ${workflow.description.replace(/\r?\n/g, "\n> ")}`, "");
  }
  lines.push(
    `共 ${workflow.steps.length} 个步骤 · 由 AgentsHub 技能工作流生成`,
    "",
  );

  if (workflow.steps.length === 0) {
    lines.push("_该工作流还没有步骤。_", "");
    return lines.join("\n");
  }

  workflow.steps.forEach((step, index) => {
    const skill = step.skillId ? skillsById?.get(step.skillId) : undefined;
    const missing = Boolean(step.skillId) && !skill;
    const number = index + 1;
    lines.push(`## 步骤 ${number}：${step.skillName}`, "");
    lines.push(
      `- 技能：${step.skillName}${missing ? `（${MISSING_SKILL_MARK}）` : ""}`,
    );
    if (skill?.ai_analysis_summary) {
      lines.push(`- 用途：${skill.ai_analysis_summary}`);
    }
    if (step.note) {
      lines.push(`- 输入/输出约定：${step.note}`);
    }
    lines.push("");
  });

  return lines.join("\n");
}

/** Build a short one-line summary used in lists and the export menu. */
export function summarizeWorkflow(
  workflow: SkillWorkflow,
): string {
  const missing = workflow.steps.filter(
    (step) => step.skillId === null,
  ).length;
  const base = `${workflow.steps.length} 个步骤`;
  if (missing === 0) return base;
  return `${base} · ${missing} 个缺失`;
}

export { escapeTableCell as escapeWorkflowTableCell };
