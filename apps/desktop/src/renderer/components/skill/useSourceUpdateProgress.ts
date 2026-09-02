import { useCallback, useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";
import type { SkillImportProgressDetail } from "@agentshub/shared/types";

/** Generate a client-side correlation id for one check or update request. */
export function generateSourceUpdateRequestId(): string {
  return `skill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Map main-process progress messages to localized labels. */
const PROGRESS_MESSAGE_KEYS: Record<string, [string, string]> = {
  "cloning-repository": ["skill.progressCloning", "Cloning repository…"],
  "downloading-repository-archive": [
    "skill.progressArchive",
    "Downloading repository archive…",
  ],
  "reading-files": ["skill.progressReading", "Reading package files…"],
  "reading-files-fingerprint": [
    "skill.progressReading",
    "Reading package files…",
  ],
  "safety-scanning": ["skill.progressSafetyScan", "Scanning package safety…"],
  "writing-install": ["skill.progressWriting", "Writing update…"],
};

/** Localize one progress detail, appending the clone percentage when known. */
export function formatSourceUpdateProgressLabel(
  progress: Pick<SkillImportProgressDetail, "message" | "clonePercent">,
  t: TFunction,
): string {
  const [key, fallback] =
    PROGRESS_MESSAGE_KEYS[progress.message] ??
    (["skill.progressWorking", "Working…"] as [string, string]);
  const label = t(key, fallback);
  if (typeof progress.clonePercent !== "number") return label;
  return t("skill.progressWithPercent", {
    defaultValue: "{{label}} {{percent}}%",
    label,
    percent: Math.round(progress.clonePercent),
  });
}

/**
 * Track live package-operation progress for one Skill source check or
 * update. Events are correlated by a request id the caller registers with
 * `beginRequest` right before invoking the store action, so stale events
 * from a previous operation never overwrite the current display. `endRequest`
 * drops the id and the buffered detail once the operation settles.
 */
export function useSourceUpdateProgress() {
  const [progress, setProgress] =
    useState<SkillImportProgressDetail | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);

  useEffect(() => {
    return window.api.skill.onPackageOperationProgress((next) => {
      if (
        !activeRequestIdRef.current ||
        next.requestId !== activeRequestIdRef.current
      ) {
        return;
      }
      setProgress(next);
    });
  }, []);

  const beginRequest = useCallback((requestId: string) => {
    activeRequestIdRef.current = requestId;
    setProgress(null);
  }, []);

  const endRequest = useCallback(() => {
    activeRequestIdRef.current = null;
    setProgress(null);
  }, []);

  return { progress, beginRequest, endRequest };
}
