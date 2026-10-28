import { useEffect } from "react";
import { useSkillStore } from "../../stores/skill.store";

/**
 * Consumes the plugin child-skill deploy request: validates the requested
 * skill ids against the loaded library and hands the valid ids to the caller
 * (SkillManager switches to selection mode and opens the batch deploy
 * dialog). Extracted from SkillManager to keep that orchestrator under the
 * file-size budget.
 */
export function usePluginChildSkillDeployRequest({
  skillDistribution,
  onConsume,
}: {
  skillDistribution: boolean;
  onConsume: (validSkillIds: string[]) => void;
}) {
  const pendingPluginChildDeploySkillIds = useSkillStore(
    (state) => state.pendingPluginChildDeploySkillIds ?? [],
  );
  const consumePluginChildSkillDeployRequest = useSkillStore(
    (state) => state.consumePluginChildSkillDeployRequest,
  );
  const skills = useSkillStore((state) => state.skills);

  useEffect(() => {
    if (pendingPluginChildDeploySkillIds.length === 0) {
      return;
    }

    if (!skillDistribution) {
      consumePluginChildSkillDeployRequest();
      return;
    }

    if (skills.length === 0) {
      return;
    }

    const skillIds = new Set(skills.map((skill) => skill.id));
    const validIds = pendingPluginChildDeploySkillIds.filter((id) =>
      skillIds.has(id),
    );
    consumePluginChildSkillDeployRequest();

    if (validIds.length === 0) {
      return;
    }

    onConsume(validIds);
  }, [
    consumePluginChildSkillDeployRequest,
    onConsume,
    pendingPluginChildDeploySkillIds,
    skillDistribution,
    skills,
  ]);
}
