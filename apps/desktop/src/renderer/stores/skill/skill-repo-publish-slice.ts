import type {
  SkillRepoPublishPreview,
  SkillRepoPublishResult,
} from "@agentshub/shared/types";
import { SKILL_PACKAGE_FINGERPRINT_ALGORITHM } from "@agentshub/shared/utils/skill-source-update";

import { computeSkillContentHash } from "../../services/skill-store-update";
import type {
  SkillState,
  SkillStoreGet,
  SkillStoreSet,
} from "./skill-store-types";
import { buildSourceBaselineFields } from "./skill-source-update-baseline";

/**
 * Local → repository sync-back ("publish") for Skills installed from the
 * user's own GitHub repositories. Preview is a thin IPC pass-through;
 * publish additionally realigns the skill's source baseline fields after a
 * successful push so the update-status machinery reports `up-to-date`
 * instead of a phantom `conflict`.
 */

/** The sentinel version meaning "no advertised version" (see workflow). */
const SOURCE_VERSION_SENTINEL = "source";

function clearInFlight(
  set: SkillStoreSet,
  skillId: string,
): void {
  set((state) => {
    const next = { ...state.repoPublishInFlight };
    delete next[skillId];
    return { repoPublishInFlight: next };
  });
}

/**
 * After a successful push the remote HEAD equals the local directory, so the
 * install baseline must move to the pushed content. Any failure here must not
 * fail the publish itself: statuses heal on the next source check.
 */
async function realignBaselineAfterPublish(
  get: SkillStoreGet,
  set: SkillStoreSet,
  skillId: string,
): Promise<void> {
  try {
    const synced = await get().syncSkillFromRepo(skillId);
    const skill =
      synced ?? get().skills.find((item) => item.id === skillId) ?? null;
    if (!skill) return;
    const content = skill.content ?? skill.instructions ?? "";
    const contentHash = await computeSkillContentHash(content);
    const repoPath = await window.api.skill.getRepoPath(skillId);
    const directoryFingerprint = repoPath
      ? (await window.api.skill.getLocalPackageSnapshot(repoPath))
          .directoryFingerprint
      : undefined;
    const installedVersion =
      skill.version && skill.version !== SOURCE_VERSION_SENTINEL
        ? skill.version
        : undefined;
    await get().updateSkill(skillId, {
      ...(installedVersion ? { installed_version: installedVersion } : {}),
      installed_content_hash: contentHash,
      ...buildSourceBaselineFields({
        contentHash,
        directoryFingerprint,
        checkedAt: Date.now(),
      }),
    });
    // Drop the stale cached status so the next render/check reflects the push.
    set((state) => {
      const statuses = { ...state.skillUpdateStatuses };
      delete statuses[skillId];
      return { skillUpdateStatuses: statuses };
    });
  } catch (error) {
    console.warn("Failed to realign source baseline after publish:", error);
  }
}

export function createSkillRepoPublishSlice(
  set: SkillStoreSet,
  get: SkillStoreGet,
): Pick<
  SkillState,
  "repoPublishInFlight" | "previewSkillRepoPublish" | "publishSkillToRepo"
> {
  return {
    repoPublishInFlight: {},
    previewSkillRepoPublish: (skillId: string): Promise<SkillRepoPublishPreview> =>
      window.api.skill.previewRepoPublish({ skillId }),
    publishSkillToRepo: async (
      skillId: string,
      options?: { message?: string; requestId?: string },
    ): Promise<SkillRepoPublishResult> => {
      set((state) => ({
        repoPublishInFlight: { ...state.repoPublishInFlight, [skillId]: true },
      }));
      try {
        const result = await window.api.skill.publishSkillToRepo({
          skillId,
          ...(options?.message ? { message: options.message } : {}),
          ...(options?.requestId ? { requestId: options.requestId } : {}),
        });
        if (result.pushed) {
          await realignBaselineAfterPublish(get, set, skillId);
        }
        return result;
      } finally {
        clearInFlight(set, skillId);
      }
    },
  } satisfies Pick<
    SkillState,
    "repoPublishInFlight" | "previewSkillRepoPublish" | "publishSkillToRepo"
  >;
}
