import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LinkIcon, Loader2Icon, XIcon } from "lucide-react";
import type { Skill } from "@agentshub/shared/types";

import { useToast } from "../ui/Toast";

interface SkillLinkRemoteDialogProps {
  skill: Skill;
  onClose: () => void;
  /** Called after a successful link so callers can refresh projections. */
  onLinked: () => void | Promise<void>;
}

/** Map a link-remote errorCode to a user-facing message key. */
export function linkRemoteErrorKey(errorCode: string | undefined): string {
  switch (errorCode) {
    case "invalid-url":
      return "skill.linkRemoteInvalidUrl";
    case "invalid-branch":
      return "skill.linkRemoteInvalidBranch";
    case "already-git":
      return "skill.linkRemoteAlreadyGit";
    case "fetch-failed":
      return "skill.linkRemoteFetchFailed";
    default:
      return "skill.linkRemoteFailed";
  }
}

/**
 * Detail-page entry for linking a plain library directory to a git remote
 * (DES-SKL-012). A failure leaves the directory plain, so the same dialog
 * can simply be retried.
 * 详情页为普通库目录关联 git 远端的入口（DES-SKL-012）。失败后目录仍是
 * 普通目录，同一对话框可直接重试。
 */
export function SkillLinkRemoteDialog({
  skill,
  onClose,
  onLinked,
}: SkillLinkRemoteDialogProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [url, setUrl] = useState(skill.source_url?.trim() ?? "");
  const [branch, setBranch] = useState(skill.source_branch?.trim() ?? "");
  const [busy, setBusy] = useState(false);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (busy || !url.trim()) return;
    setBusy(true);
    setErrorDetail(null);
    try {
      const result = await window.api.skill.library.linkRemote({
        skillId: skill.id,
        url: url.trim(),
        ...(branch.trim() ? { branch: branch.trim() } : {}),
      });
      if (result.ok) {
        showToast(
          t("skill.linkRemoteSuccess", "Remote linked successfully"),
          "success",
        );
        await onLinked();
        onClose();
        return;
      }
      setErrorDetail(
        [
          t(linkRemoteErrorKey(result.errorCode), "Link failed"),
          result.detail ? `(${result.detail})` : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (error) {
      setErrorDetail(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-border app-wallpaper-panel-strong shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <LinkIcon aria-hidden="true" className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">
              {t("skill.linkRemoteTitle", "Link Remote")}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t("common.close", "Close")}
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <XIcon aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <p className="text-xs text-muted-foreground">
            {t(
              "skill.linkRemoteHint",
              "Turn this plain folder into a git checkout: existing files stay untouched, only files missing locally are restored from the remote.",
            )}
          </p>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("skill.linkRemoteUrlLabel", "Repository URL")}
            </span>
            <input
              type="text"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://github.com/user/repo.git"
              disabled={busy}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("skill.linkRemoteBranchLabel", "Branch (optional)")}
            </span>
            <input
              type="text"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              placeholder={t("skill.linkRemoteBranchPlaceholder", "remote default")}
              disabled={busy}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50"
            />
          </label>
          {errorDetail ? (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorDetail}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
          >
            {t("common.cancel", "Cancel")}
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={busy || !url.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? (
              <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <LinkIcon aria-hidden="true" className="h-4 w-4" />
            )}
            {busy
              ? t("skill.linkRemoteLinking", "Linking…")
              : t("skill.linkRemoteAction", "Link remote")}
          </button>
        </div>
      </div>
    </div>
  );
}
