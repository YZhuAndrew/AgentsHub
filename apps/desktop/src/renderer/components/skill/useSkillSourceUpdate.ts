import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { Skill, SkillUpdateSafetyReview } from "@agentshub/shared/types";
import type {
  RegistrySkillUpdateCheck,
  RegistrySkillUpdateStatus,
} from "../../services/skill-store-update";
import {
  isLibraryGitSkill,
} from "../../services/skill-library-git-update";
import { useSettingsStore } from "../../stores/settings.store";
import { useSkillStore } from "../../stores/skill.store";
import { useToast } from "../ui/Toast";
import { formatSkillPackageOperationError } from "./detail-utils";
import { formatSkillSourceUnavailableMessage } from "./skill-source-update-diagnostics";
import {
  generateSourceUpdateRequestId,
  useSourceUpdateProgress,
} from "./useSourceUpdateProgress";

type ToastKind = "success" | "warning" | "error" | "info";
interface PendingSafetyReview {
  review: SkillUpdateSafetyReview;
  overwriteLocalChanges: boolean;
}

function requiresSourceReview(status: RegistrySkillUpdateStatus): boolean {
  return (
    status === "update-available" ||
    status === "local-modified" ||
    status === "conflict" ||
    status === "baseline-missing"
  );
}

/**
 * Library git skills have no package fingerprint to review: only a clean
 * behind-state opens the apply dialog. A dirty or diverged tree is toasted
 * instead — the ff-only update refuses it anyway, and "overwrite local
 * changes" has no git meaning.
 * 库 git 技能没有包指纹可审：只有干净的落后状态才打开应用对话框。脏或
 * 分叉的工作树只做提示——ff-only 更新本就会拒绝，“覆盖本地修改”对 git
 * 没有意义。
 */
function requiresLibraryGitReview(
  status: RegistrySkillUpdateStatus,
): boolean {
  return status === "update-available";
}

function requiresLocalOverwrite(status: RegistrySkillUpdateStatus): boolean {
  return (
    status === "local-modified" ||
    status === "conflict" ||
    status === "baseline-missing"
  );
}

const STATUS_TOASTS: Partial<
  Record<RegistrySkillUpdateStatus, [string, string, ToastKind]>
> = {
  "up-to-date": ["skill.sourceUpToDate", "Already up to date", "success"],
  "update-available": [
    "skill.sourceUpdateAvailable",
    "Update available",
    "info",
  ],
  "local-modified": [
    "skill.sourceUpdateLocalModified",
    "Local changes detected. Create a snapshot or review changes before updating.",
    "warning",
  ],
  conflict: [
    "skill.sourceUpdateConflict",
    "Source and local content both changed. Review versions before overwriting.",
    "warning",
  ],
  "baseline-missing": [
    "skill.sourceUpdateBaselineMissing",
    "Unable to reconcile history. Keep local changes as a baseline, reset from source, or detach the source binding.",
    "warning",
  ],
  "source-unavailable": [
    "skill.sourceUnavailable",
    "Source is unavailable. Check the source URL or try again later.",
    "error",
  ],
  "no-source": [
    "skill.sourceUpdateNoSource",
    "This Skill is local only.",
    "info",
  ],
};

function useSourceUpdateState(skillId?: string) {
  const [status, setStatus] = useState<RegistrySkillUpdateStatus | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [pendingReview, setPendingReview] =
    useState<PendingSafetyReview | null>(null);
  const [sourceReviewCheck, setSourceReviewCheck] =
    useState<RegistrySkillUpdateCheck | null>(null);
  const [sourceReviewOverwrite, setSourceReviewOverwrite] = useState(false);
  const [trustReviewedSource, setTrustReviewedSource] = useState(false);
  const checkInFlightRef = useRef(false);
  const updateInFlightRef = useRef(false);
  useEffect(() => {
    setStatus(null);
    setPendingReview(null);
    setSourceReviewCheck(null);
    setSourceReviewOverwrite(false);
    setTrustReviewedSource(false);
  }, [skillId]);
  return {
    status,
    setStatus,
    isChecking,
    setIsChecking,
    isUpdating,
    setIsUpdating,
    pendingReview,
    setPendingReview,
    sourceReviewCheck,
    setSourceReviewCheck,
    sourceReviewOverwrite,
    setSourceReviewOverwrite,
    trustReviewedSource,
    setTrustReviewedSource,
    checkInFlightRef,
    updateInFlightRef,
  };
}

function useSourceUpdateDependencies() {
  return {
    loadSkills: useSkillStore((state) => state.loadSkills),
    getUpdateStatus: useSkillStore(
      (state) => state.getInstalledSkillSourceUpdateStatus,
    ),
    updateFromSource: useSkillStore(
      (state) => state.updateInstalledSkillFromSource,
    ),
    trustSource: useSettingsStore((state) => state.trustSkillUpdateSource),
  };
}

function createToastHelpers(
  t: TFunction,
  showToast: (
    message: string,
    type: ToastKind,
    sendSystemNotification?: boolean,
    options?: { detail?: string },
  ) => void,
) {
  return {
    showStatus(
      status: RegistrySkillUpdateStatus,
      check?: Awaited<ReturnType<SourceUpdateDependencies["getUpdateStatus"]>>,
    ) {
      const config = STATUS_TOASTS[status] ?? [
        "skill.sourceUpdateUnavailable",
        "No source update target found",
        "error",
      ];
      const message =
        status === "source-unavailable" && check
          ? formatSkillSourceUnavailableMessage(check, t)
          : t(config[0], config[1]);
      showToast(message, config[2]);
    },
    showError(error: unknown) {
      showToast(
        `${t("skill.updateFailed", "Update failed")}: ${formatSkillPackageOperationError(error, t)}`,
        "error",
        false,
        { detail: error instanceof Error ? error.message : String(error) },
      );
    },
    showSuccess() {
      showToast(
        t("skill.sourceUpdateSuccess", "Updated from source"),
        "success",
      );
    },
    showLinkedLocalBlocked() {
      showToast(
        t(
          "skill.linkedLocalUpdateBlocked",
          "This Skill is linked to an external folder. Convert it to a managed copy before updating from source, or update the external folder manually.",
        ),
        "warning",
      );
    },
  };
}

type SourceUpdateState = ReturnType<typeof useSourceUpdateState>;
type SourceUpdateDependencies = ReturnType<typeof useSourceUpdateDependencies>;
type ToastHelpers = ReturnType<typeof createToastHelpers>;

function createCheckAction(
  selectedSkill: Skill | null,
  state: SourceUpdateState,
  dependencies: SourceUpdateDependencies,
  toast: ToastHelpers,
  progress: ReturnType<typeof useSourceUpdateProgress>,
) {
  const isLibraryGit = isLibraryGitSkill(selectedSkill);
  return async () => {
    if (!selectedSkill || state.checkInFlightRef.current) return;
    state.checkInFlightRef.current = true;
    state.setIsChecking(true);
    const requestId = generateSourceUpdateRequestId();
    progress.beginRequest(requestId);
    try {
      const result = await dependencies.getUpdateStatus(selectedSkill.id, {
        requestId,
      });
      const status = result?.status ?? "source-unavailable";
      state.setStatus(status);
      const openReview =
        result &&
        (isLibraryGit
          ? requiresLibraryGitReview(status)
          : requiresSourceReview(status));
      if (openReview) {
        state.setSourceReviewCheck(result);
        state.setSourceReviewOverwrite(
          !isLibraryGit && requiresLocalOverwrite(status),
        );
      } else {
        state.setSourceReviewCheck(null);
        state.setSourceReviewOverwrite(false);
        toast.showStatus(status, result);
      }
    } catch (error) {
      console.error("Failed to check source updates:", error);
      toast.showError(error);
    } finally {
      state.checkInFlightRef.current = false;
      state.setIsChecking(false);
      progress.endRequest();
    }
  };
}

async function handleApplyResult(
  result: Awaited<ReturnType<SourceUpdateDependencies["updateFromSource"]>>,
  overwriteLocalChanges: boolean,
  state: SourceUpdateState,
  dependencies: SourceUpdateDependencies,
  toast: ToastHelpers,
  isLibraryGit: boolean,
) {
  if (!result) return toast.showStatus("source-unavailable");
  if (result.status === "safety-review-required") {
    state.setSourceReviewCheck(null);
    state.setPendingReview({ review: result.review, overwriteLocalChanges });
    state.setTrustReviewedSource(false);
  } else if (result.status === "linked-local-blocked") {
    state.setSourceReviewCheck(null);
    state.setStatus(result.check.status);
    toast.showLinkedLocalBlocked();
  } else if (result.status !== "updated") {
    state.setStatus(result.check.status);
    const openReview =
      isLibraryGit
        ? requiresLibraryGitReview(result.check.status)
        : requiresSourceReview(result.check.status);
    if (openReview) {
      state.setSourceReviewCheck(result.check);
      state.setSourceReviewOverwrite(
        !isLibraryGit && requiresLocalOverwrite(result.check.status),
      );
    } else {
      state.setSourceReviewCheck(null);
      toast.showStatus(result.check.status, result.check);
    }
  } else {
    state.setSourceReviewCheck(null);
    state.setSourceReviewOverwrite(false);
    state.setStatus("up-to-date");
    await dependencies.loadSkills();
    toast.showSuccess();
  }
}

function createApplyAction(
  selectedSkill: Skill | null,
  state: SourceUpdateState,
  dependencies: SourceUpdateDependencies,
  toast: ToastHelpers,
  progress: ReturnType<typeof useSourceUpdateProgress>,
) {
  const isLibraryGit = isLibraryGitSkill(selectedSkill);
  return async (overwriteLocalChanges = false) => {
    if (!selectedSkill || state.updateInFlightRef.current) return;
    state.updateInFlightRef.current = true;
    state.setIsUpdating(true);
    const requestId = generateSourceUpdateRequestId();
    progress.beginRequest(requestId);
    try {
      const result = overwriteLocalChanges
        ? await dependencies.updateFromSource(selectedSkill.id, {
            overwriteLocalChanges: true,
            requestId,
          })
        : await dependencies.updateFromSource(selectedSkill.id, {
            requestId,
          });
      await handleApplyResult(
        result,
        overwriteLocalChanges,
        state,
        dependencies,
        toast,
        isLibraryGit,
      );
    } catch (error) {
      console.error("Failed to update from source:", error);
      toast.showError(error);
    } finally {
      state.updateInFlightRef.current = false;
      state.setIsUpdating(false);
      progress.endRequest();
    }
  };
}

async function handleConfirmedResult(
  result: Awaited<ReturnType<SourceUpdateDependencies["updateFromSource"]>>,
  pending: PendingSafetyReview,
  state: SourceUpdateState,
  dependencies: SourceUpdateDependencies,
  toast: ToastHelpers,
) {
  if (result?.status === "safety-review-required") {
    state.setPendingReview({ ...pending, review: result.review });
  } else if (result?.status !== "updated") {
    state.setPendingReview(null);
    if (result) toast.showStatus(result.check.status);
  } else {
    if (state.trustReviewedSource)
      dependencies.trustSource(pending.review.sourceKey);
    state.setPendingReview(null);
    state.setStatus("up-to-date");
    await dependencies.loadSkills();
    toast.showSuccess();
  }
}

function createConfirmAction(
  selectedSkill: Skill | null,
  state: SourceUpdateState,
  dependencies: SourceUpdateDependencies,
  toast: ToastHelpers,
  progress: ReturnType<typeof useSourceUpdateProgress>,
) {
  return async () => {
    if (!selectedSkill || !state.pendingReview) return;
    const pending = state.pendingReview;
    state.setIsUpdating(true);
    const requestId = generateSourceUpdateRequestId();
    progress.beginRequest(requestId);
    try {
      const result = await dependencies.updateFromSource(selectedSkill.id, {
        overwriteLocalChanges: pending.overwriteLocalChanges,
        approvedPackageFingerprint: pending.review.packageFingerprint,
        requestId,
      });
      await handleConfirmedResult(result, pending, state, dependencies, toast);
    } catch (error) {
      toast.showError(error);
    } finally {
      state.setIsUpdating(false);
      progress.endRequest();
    }
  };
}

export function useSkillSourceUpdate(selectedSkill: Skill | null) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const state = useSourceUpdateState(selectedSkill?.id);
  const dependencies = useSourceUpdateDependencies();
  const progress = useSourceUpdateProgress();
  const toast = createToastHelpers(t, showToast);
  return {
    isChecking: state.isChecking,
    isUpdating: state.isUpdating,
    progress: progress.progress,
    pendingReview: state.pendingReview,
    sourceReviewCheck: state.sourceReviewCheck,
    sourceReviewOverwrite: state.sourceReviewOverwrite,
    trustReviewedSource: state.trustReviewedSource,
    setTrustReviewedSource: state.setTrustReviewedSource,
    check: createCheckAction(
      selectedSkill,
      state,
      dependencies,
      toast,
      progress,
    ),
    applySourceReview: () =>
      createApplyAction(
        selectedSkill,
        state,
        dependencies,
        toast,
        progress,
      )(state.sourceReviewOverwrite),
    confirmReview: createConfirmAction(
      selectedSkill,
      state,
      dependencies,
      toast,
      progress,
    ),
    closeReview: () => {
      if (!state.isUpdating) state.setPendingReview(null);
    },
    closeSourceReview: () => {
      if (!state.isUpdating) {
        state.setSourceReviewCheck(null);
        state.setSourceReviewOverwrite(false);
      }
    },
  };
}
