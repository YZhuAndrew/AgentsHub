import type { ScannedSkill } from "@agentshub/shared/types";

/**
 * Fill in `instructions` from the scanned SKILL.md when a scan source did
 * not inline them, so import produces a usable library skill. Shared by the
 * project and agent import flows.
 */
export async function hydrateScannedSkillInstructions<
  T extends ScannedSkill,
>(scannedSkill: T): Promise<T> {
  if (scannedSkill.instructions.trim()) {
    return scannedSkill;
  }
  try {
    const repoSkillMd =
      (await window.api.skill.readLocalFileByPath?.(
        scannedSkill.localPath,
        "SKILL.md",
      )) ?? null;
    return repoSkillMd?.content && repoSkillMd.content.trim().length > 0
      ? { ...scannedSkill, instructions: repoSkillMd.content }
      : scannedSkill;
  } catch {
    return scannedSkill;
  }
}
