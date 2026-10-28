/**
 * Shared display helpers for scanned skill paths in the project and agent
 * skill lists. The card keeps the last three path segments so the hidden
 * source directory (`.agents/skills/`, `.claude/skills/`, ...) stays visible.
 */
const DISPLAY_SEGMENT_COUNT = 3;

export function inferScannedSkillDisplayPath(localPath: string): string {
  if (!localPath) {
    return "";
  }

  const normalized = localPath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= DISPLAY_SEGMENT_COUNT) {
    return localPath;
  }

  return `.../${parts.slice(-DISPLAY_SEGMENT_COUNT).join("/")}`;
}
