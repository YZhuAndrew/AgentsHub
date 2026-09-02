import { describe, expect, it } from "vitest";
import type { Skill, SkillWorkflow } from "@agentshub/shared/types";

import {
  buildWorkflowPlaybook,
  summarizeWorkflow,
} from "../../../src/renderer/services/workflow-export";

function makeWorkflow(overrides: Partial<SkillWorkflow> = {}): SkillWorkflow {
  return {
    id: "wf-1",
    name: "写作流水线",
    description: "从灵感到成稿",
    iconEmoji: "✍️",
    sortOrder: 0,
    steps: [],
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "skill-1",
    name: overrides.name ?? "writer",
    protocol_type: "skill",
    is_favorite: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  } as Skill;
}

describe("buildWorkflowPlaybook", () => {
  it("renders an empty workflow placeholder", () => {
    const md = buildWorkflowPlaybook(makeWorkflow());
    expect(md).toContain("# ✍️ 写作流水线");
    expect(md).toContain("> 从灵感到成稿");
    expect(md).toContain("共 0 个步骤");
    expect(md).toContain("还没有步骤");
  });

  it("renders each step with notes and skill summaries", () => {
    const workflow = makeWorkflow({
      iconEmoji: null,
      steps: [
        {
          id: "s1",
          workflowId: "wf-1",
          skillId: "skill-1",
          skillName: "writer",
          position: 0,
          note: "输入主题，输出初稿",
          createdAt: 1,
        },
        {
          id: "s2",
          workflowId: "wf-1",
          skillId: "skill-2",
          skillName: "artist",
          position: 1,
          note: null,
          createdAt: 1,
        },
      ],
    });
    const skillsById = new Map([
      ["skill-1", makeSkill({ id: "skill-1", ai_analysis_summary: "写作技能" })],
    ]);

    const md = buildWorkflowPlaybook(workflow, skillsById);
    expect(md).toContain("# 写作流水线");
    expect(md).toContain("## 步骤 1：writer");
    expect(md).toContain("- 用途：写作技能");
    expect(md).toContain("- 输入/输出约定：输入主题，输出初稿");
    expect(md).toContain("## 步骤 2：artist");
    expect(md).toContain("共 2 个步骤");
  });

  it("marks steps whose skill was deleted instead of dropping them", () => {
    const workflow = makeWorkflow({
      steps: [
        {
          id: "s1",
          workflowId: "wf-1",
          skillId: "gone",
          skillName: "排版",
          position: 1,
          note: null,
          createdAt: 1,
        },
      ],
    });
    const md = buildWorkflowPlaybook(workflow, new Map());
    expect(md).toContain("## 步骤 1：排版");
    expect(md).toContain("已缺失");
  });

  it("does not treat a skill-less step as missing", () => {
    const workflow = makeWorkflow({
      steps: [
        {
          id: "s1",
          workflowId: "wf-1",
          skillId: null,
          skillName: "手动整理",
          position: 0,
          note: null,
          createdAt: 1,
        },
      ],
    });
    expect(buildWorkflowPlaybook(workflow)).not.toContain("已缺失");
  });

  it("keeps markdown structure intact with special characters and CJK", () => {
    const workflow = makeWorkflow({
      name: "A | B #标题",
      description: "多行\n描述 > 引用",
      steps: [
        {
          id: "s1",
          workflowId: "wf-1",
          skillId: null,
          skillName: "skill `with` pipes |",
          position: 0,
          note: "note | with <special> chars 🎨 中文",
          createdAt: 1,
        },
      ],
    });
    const md = buildWorkflowPlaybook(workflow);
    expect(md).toContain("A | B #标题");
    expect(md).toContain("多行\n> 描述 > 引用");
    expect(md).toContain("note | with <special> chars 🎨 中文");
    expect(md).toContain("skill `with` pipes |");
  });

  it("is deterministic for identical inputs", () => {
    const workflow = makeWorkflow({
      steps: [
        {
          id: "s1",
          workflowId: "wf-1",
          skillId: null,
          skillName: "a",
          position: 0,
          note: null,
          createdAt: 1,
        },
      ],
    });
    expect(buildWorkflowPlaybook(workflow)).toBe(buildWorkflowPlaybook(workflow));
  });
});

describe("summarizeWorkflow", () => {
  it("reports step count and missing markers", () => {
    const workflow = makeWorkflow({
      steps: [
        { id: "1", workflowId: "wf", skillId: "a", skillName: "a", position: 0, createdAt: 1 },
        { id: "2", workflowId: "wf", skillId: null, skillName: "b", position: 1, createdAt: 1 },
      ],
    });
    expect(summarizeWorkflow(workflow)).toBe("2 个步骤 · 1 个缺失");
    expect(summarizeWorkflow(makeWorkflow())).toBe("0 个步骤");
  });
});
