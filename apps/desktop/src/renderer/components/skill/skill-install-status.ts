/**
 * Stable membership signature for install-status batch fetches. Store writes
 * that replace skill objects without changing which skills exist (favorites,
 * tags, analysis results) must not re-run the per-platform filesystem scan,
 * so effects key their fetch on this id signature plus the store's
 * `skillPlatformStatusVersion` counter instead of the array identity.
 */
export function computeSkillIdSignature(
  skills: readonly { readonly id: string }[],
): string {
  return Array.from(new Set(skills.map((skill) => skill.id)))
    .sort()
    .join(",");
}
