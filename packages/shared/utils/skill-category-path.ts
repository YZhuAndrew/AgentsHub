/**
 * Two-level category paths for the skill AI index ("大类/小类").
 *
 * The hierarchy is encoded in the label value itself: `ai_categories` stays a
 * plain string array where an entry is either a flat major ("写作") or a
 * "major/minor" path ("写作/博客"). Legacy flat labels therefore keep working
 * without any migration.
 */

export const CATEGORY_PATH_SEPARATOR = "/";

export interface SplitCategoryPath {
  major: string;
  minor?: string;
}

/** Split "major/minor" into its segments; flat labels have no minor. */
export function splitCategoryPath(category: string): SplitCategoryPath {
  const separator = category.indexOf(CATEGORY_PATH_SEPARATOR);
  if (separator < 0) {
    return { major: category.trim(), minor: undefined };
  }
  const major = category.slice(0, separator).trim();
  const minor = category.slice(separator + CATEGORY_PATH_SEPARATOR.length).trim();
  return { major, minor: minor || undefined };
}

/** Join a major and an optional minor back into a path label. */
export function buildCategoryPath(major: string, minor?: string): string {
  const trimmedMinor = minor?.trim();
  if (!trimmedMinor) {
    return major.trim();
  }
  return `${major.trim()}${CATEGORY_PATH_SEPARATOR}${trimmedMinor}`;
}

/**
 * Whether any category belongs to the given scope: the exact path itself or
 * any path under that major (when the scope is a major without minor).
 */
export function matchesCategoryScope(
  categories: readonly string[],
  scope: string,
): boolean {
  return categories.some(
    (category) =>
      category === scope ||
      category.startsWith(`${scope}${CATEGORY_PATH_SEPARATOR}`),
  );
}
