import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Skill } from "@agentshub/shared/types";

import {
  buildLibraryGitBadgeMap,
  type LibraryGitBadgeKind,
} from "../../services/skill-library-git-update";
import { SkillBatchLinkRemoteDialog } from "./SkillBatchLinkRemoteDialog";
import { SkillLinkRemoteDialog } from "./SkillLinkRemoteDialog";
import { SkillMoveDialog } from "./SkillMoveDialog";
import { SkillRecloneDialog } from "./SkillRecloneDialog";

type RoutedStatuses = Record<string, { status: string }>;

/**
 * Badge map for the skill list: library git skills keyed by id, routed
 * check status first, persisted git_status column as fallback.
 * 技能列表的库 git 徽标映射：路由检查状态优先，退回持久化 git_status 列。
 */
export function useLibraryGitBadges(
  skills: Skill[],
  skillUpdateStatuses: RoutedStatuses,
): Map<string, LibraryGitBadgeKind> {
  return useMemo(
    () =>
      buildLibraryGitBadgeMap(
        skills,
        Object.fromEntries(
          Object.entries(skillUpdateStatuses).map(
            ([skillId, check]) => [skillId, check.status],
          ),
        ),
      ),
    [skills, skillUpdateStatuses],
  );
}

/** Plain library folders with a recorded source: batch-link candidates. */
export function getBatchLinkRemoteCandidates(skills: Skill[]): Skill[] {
  return skills.filter(
    (skill) =>
      Boolean(skill.library_root_id) &&
      Boolean(skill.repo_kind) &&
      skill.repo_kind !== "git" &&
      skill.library_state !== "missing" &&
      skill.library_state !== "unavailable" &&
      Boolean(skill.source_url?.trim()),
  );
}

interface BatchLinkRemoteLauncher {
  open: boolean;
  setOpen: (open: boolean) => void;
  candidates: Skill[];
  dialog: React.ReactNode;
}

/**
 * Owns the batch link-remote dialog lifecycle so list containers stay thin:
 * candidates derive from the skill rows, results live inside the dialog.
 * 托管批量关联对话框的生命周期，列表容器保持轻薄：候选由技能行派生，
 * 结果由对话框内部持有。
 */
export function useSkillBatchLinkRemote(
  skills: Skill[],
  reload: () => Promise<unknown>,
): BatchLinkRemoteLauncher {
  const [open, setOpen] = useState(false);
  const candidates = useMemo(
    () => getBatchLinkRemoteCandidates(skills),
    [skills],
  );
  const dialog = open ? (
    <SkillBatchLinkRemoteDialog
      skills={candidates}
      onClose={() => setOpen(false)}
      onLinked={() => void reload()}
    />
  ) : null;
  return { open, setOpen, candidates, dialog };
}

interface LinkRemoteEntry {
  headerEntry: { label: string; busy: boolean; onClick: () => void };
  dialog: React.ReactNode;
}

/**
 * Detail-page link-remote entry for plain library directories: header
 * button state plus the dialog, kept out of the page component.
 * 普通库目录的详情页关联远端入口：头部按钮状态与对话框，收敛在页面
 * 组件之外。
 */
export function useSkillLinkRemoteEntry(
  selectedSkill: Skill | null,
  reload: () => Promise<unknown>,
): LinkRemoteEntry {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const canLink = Boolean(
    selectedSkill &&
      selectedSkill.library_root_id &&
      selectedSkill.repo_kind &&
      selectedSkill.repo_kind !== "git",
  );
  const headerEntry = {
    label: t("skill.linkRemoteAction", "Link remote"),
    busy: false,
    onClick: () => setOpen(true),
  };
  const dialog =
    open && selectedSkill ? (
      <SkillLinkRemoteDialog
        skill={selectedSkill}
        onClose={() => setOpen(false)}
        onLinked={() => {
          setOpen(false);
          void reload();
        }}
      />
    ) : null;
  return { headerEntry, dialog };
}

interface MoveEntry {
  headerEntry: { label: string; onClick: () => void };
  dialog: React.ReactNode;
}

/**
 * Detail-page "Move to…" entry for library-bound skills: header button plus
 * the move dialog, kept beside the link-remote entry.
 * 库绑定技能的详情页"移动到…"入口：头部按钮与移动对话框，与关联远端
 * 入口并列。
 */
export function useSkillMoveEntry(
  selectedSkill: Skill | null,
  reload: () => Promise<unknown>,
): MoveEntry {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const canMove = Boolean(selectedSkill && selectedSkill.library_root_id);
  const headerEntry = {
    label: t("skill.moveToAction", "移动到…"),
    onClick: () => setOpen(true),
  };
  const dialog =
    open && selectedSkill ? (
      <SkillMoveDialog
        skill={selectedSkill}
        onClose={() => setOpen(false)}
        onMoved={() => {
          setOpen(false);
          void reload();
        }}
      />
    ) : null;
  return { headerEntry, dialog };
}

interface RecloneEntry {
  headerEntry: { label: string; onClick: () => void } | null;
  dialog: React.ReactNode;
}

/**
 * Detail-page re-clone entry for missing library skills (restored manifest
 * rows or locally deleted directories): header button plus the re-clone
 * dialog where the user picks the target library root.
 * 缺失库技能（恢复的清单行或本地删除）的详情页重新克隆入口：头部按钮与
 * 重新克隆对话框，由用户选择目标技能库目录。
 */
export function useSkillRecloneEntry(
  selectedSkill: Skill | null,
  reload: () => Promise<unknown>,
): RecloneEntry {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const canReclone = Boolean(
    selectedSkill &&
      selectedSkill.library_state === "missing" &&
      selectedSkill.repo_kind === "git" &&
      selectedSkill.source_url,
  );
  const headerEntry = canReclone
    ? {
        label: t("skill.recloneAction", "重新克隆"),
        onClick: () => setOpen(true),
      }
    : null;
  const dialog =
    open && selectedSkill ? (
      <SkillRecloneDialog
        skill={selectedSkill}
        onClose={() => setOpen(false)}
        onRecloned={() => {
          setOpen(false);
          void reload();
        }}
      />
    ) : null;
  return { headerEntry, dialog };
}
