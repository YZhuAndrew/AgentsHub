import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { SkillDeployDirtyTargetInfo } from "@agentshub/shared/types";

import { ConfirmDialog } from "../ui/ConfirmDialog";

interface PendingDirtyOverwrite {
  dirty: SkillDeployDirtyTargetInfo;
  forceInstall: () => Promise<unknown>;
  settle: (overwrite: boolean, error?: unknown) => void;
}

export interface DeployDirtyOverwriteApi {
  /**
   * Ask the user whether to overwrite a deployment target that was modified
   * outside of AgentsHub. Resolves `true` after the forced install finished
   * and `false` when the user kept the modified copy; rejects with the force
   * install's error so the caller's existing failure handling applies.
   */
  requestDirtyOverwrite: (
    dirty: SkillDeployDirtyTargetInfo,
    forceInstall: () => Promise<unknown>,
  ) => Promise<boolean>;
  /** Render the confirmation dialog next to the consumer's own tree. */
  renderDirtyOverwriteDialog: () => ReactNode;
}

export function useDeployDirtyOverwrite(): DeployDirtyOverwriteApi {
  const { t } = useTranslation();
  const [pending, setPending] = useState<PendingDirtyOverwrite | null>(null);
  const [isOverwriting, setIsOverwriting] = useState(false);

  const requestDirtyOverwrite = useCallback(
    (
      dirty: SkillDeployDirtyTargetInfo,
      forceInstall: () => Promise<unknown>,
    ): Promise<boolean> =>
      new Promise<boolean>((resolve, reject) => {
        setPending({
          dirty,
          forceInstall,
          settle: (overwrite, error) => {
            setPending(null);
            setIsOverwriting(false);
            if (error !== undefined) {
              reject(error);
              return;
            }
            resolve(overwrite);
          },
        });
      }),
    [],
  );

  const confirmOverwrite = async (): Promise<void> => {
    if (!pending) {
      return;
    }
    setIsOverwriting(true);
    try {
      await pending.forceInstall();
      pending.settle(true);
    } catch (error: unknown) {
      pending.settle(false, error);
    }
  };

  const renderDirtyOverwriteDialog = (): ReactNode =>
    pending ? (
      <ConfirmDialog
        isOpen
        onClose={() => pending.settle(false)}
        onConfirm={() => {
          void confirmOverwrite();
        }}
        title={t("skill.deployDirtyOverwriteTitle")}
        message={t("skill.deployDirtyOverwriteMessage", {
          targetPath: pending.dirty.targetPath,
        })}
        confirmText={t("skill.deployDirtyOverwriteConfirm")}
        cancelText={t("common.cancel")}
        variant="destructive"
        isLoading={isOverwriting}
      />
    ) : null;

  return { requestDirtyOverwrite, renderDirtyOverwriteDialog };
}
