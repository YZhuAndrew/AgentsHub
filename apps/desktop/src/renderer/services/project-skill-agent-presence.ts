/**
 * Agent-dimension semantics for the project skill list.
 *
 * Deployment presence is only tracked for managed (library) skills: it comes
 * from the same `getMdInstallStatusBatch` refresh that feeds
 * `deployedSkillNames`. Unmanaged project skills have no AgentsHub
 * distribution record, so every filter treats them as not distributed
 * instead of guessing from name matches against agent directories.
 */

export type ProjectSkillAgentFilter = "all" | "undeployed" | (string & {});

export interface ProjectSkillAgentPresenceInput {
  isInMySkills: boolean;
  deployedPlatforms: Record<string, boolean> | null | undefined;
}

export function resolveDeployedPlatformIds(
  deployedPlatforms: Record<string, boolean> | null | undefined,
  knownPlatformIds: readonly string[],
): string[] {
  if (!deployedPlatforms) {
    return [];
  }
  const knownSet = new Set(knownPlatformIds);
  const resolved: string[] = [];
  for (const platformId of knownPlatformIds) {
    if (knownSet.has(platformId) && deployedPlatforms[platformId] === true) {
      resolved.push(platformId);
    }
  }
  return resolved;
}

export function matchesProjectAgentFilter(
  input: ProjectSkillAgentPresenceInput,
  filter: ProjectSkillAgentFilter,
): boolean {
  if (filter === "all") {
    return true;
  }

  if (!input.isInMySkills) {
    return filter === "undeployed";
  }

  const deployedPlatforms = input.deployedPlatforms ?? {};
  const hasDeployment = Object.values(deployedPlatforms).some(
    (installed) => installed === true,
  );

  if (filter === "undeployed") {
    return !hasDeployment;
  }

  return deployedPlatforms[filter] === true;
}
