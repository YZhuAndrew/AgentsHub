import { Loader2Icon } from "lucide-react";

import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import { PlatformIcon } from "../ui/PlatformIcon";

interface ProjectSkillAgentToggleRowProps {
  /** Enabled distribution platforms shown as toggle icons. */
  platforms: Array<Pick<SkillPlatform, "id" | "name">>;
  /** Platform ids whose install status is currently `true`. */
  deployedPlatformIds: readonly string[];
  /** Platform ids with an install/uninstall action in flight. */
  busyPlatformIds?: readonly string[];
  onToggle: (platformId: string, nextDeployed: boolean) => void;
  labelFor: (platformName: string, nextDeployed: boolean) => string;
}

/**
 * CC-Switch style per-skill agent toggles: one icon per enabled platform,
 * lit when the skill is deployed there and dimmed otherwise; clicking an
 * icon deploys or undeploys directly.
 */
export function ProjectSkillAgentToggleRow({
  platforms,
  deployedPlatformIds,
  busyPlatformIds = [],
  onToggle,
  labelFor,
}: ProjectSkillAgentToggleRowProps) {
  if (platforms.length === 0) {
    return null;
  }

  const deployedSet = new Set(deployedPlatformIds);
  const busySet = new Set(busyPlatformIds);

  return (
    <div
      data-testid="project-skill-agent-toggles"
      className="ml-auto flex flex-wrap items-center justify-end gap-1"
    >
      {platforms.map((platform) => {
        const isDeployed = deployedSet.has(platform.id);
        const isBusy = busySet.has(platform.id);
        return (
          <button
            key={platform.id}
            type="button"
            data-testid={`project-agent-toggle-${platform.id}`}
            aria-pressed={isDeployed}
            aria-label={labelFor(platform.name, isDeployed)}
            title={labelFor(platform.name, isDeployed)}
            disabled={isBusy}
            onClick={() => onToggle(platform.id, !isDeployed)}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
              isBusy
                ? "cursor-wait bg-primary/10"
                : isDeployed
                  ? "bg-primary/10 ring-1 ring-primary/40 hover:bg-primary/20"
                  : "opacity-30 grayscale hover:opacity-80 hover:grayscale-0"
            }`}
          >
            {isBusy ? (
              <Loader2Icon
                aria-hidden="true"
                className="h-3.5 w-3.5 animate-spin text-primary"
              />
            ) : (
              <PlatformIcon
                aria-hidden="true"
                platformId={platform.id}
                size={16}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
