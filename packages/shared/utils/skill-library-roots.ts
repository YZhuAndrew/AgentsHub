import type { SkillLibraryRoot } from "../types/skill";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Normalize a persisted skill library root list: keep only entries with a
 * non-empty string id and path, preserve order, and keep the first entry for
 * duplicate ids. Never throws; invalid input yields an empty list.
 */
export function normalizeSkillLibraryRoots(value: unknown): SkillLibraryRoot[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  const roots: SkillLibraryRoot[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const { id, path, label, addedAt } = item;
    if (typeof id !== "string" || id.trim() === "") continue;
    if (typeof path !== "string" || path.trim() === "") continue;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    roots.push({
      id,
      path,
      ...(typeof label === "string" && label.trim() !== "" ? { label } : {}),
      ...(typeof addedAt === "string" && addedAt.trim() !== ""
        ? { addedAt }
        : { addedAt: "" }),
    });
  }
  return roots;
}
