import type { SkillDeployDirtyTargetInfo } from "@agentshub/shared/types";

/**
 * Extract dirty-target info from a platform install result. Install results
 * cross the IPC boundary, so the shape is validated at runtime instead of
 * trusted blindly.
 */
export function extractDeployDirtyTarget(
  result: unknown,
): SkillDeployDirtyTargetInfo | undefined {
  if (!result || typeof result !== "object") {
    return undefined;
  }
  const dirty = (result as { dirtyTarget?: unknown }).dirtyTarget;
  if (!dirty || typeof dirty !== "object") {
    return undefined;
  }
  const targetPath = (dirty as { targetPath?: unknown }).targetPath;
  if (typeof targetPath !== "string" || targetPath.length === 0) {
    return undefined;
  }
  return dirty as SkillDeployDirtyTargetInfo;
}
