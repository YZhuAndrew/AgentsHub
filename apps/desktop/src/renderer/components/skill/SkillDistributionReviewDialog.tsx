import { useTranslation } from "react-i18next";
import { ShieldAlertIcon } from "lucide-react";

import type {
  SkillInstallMode,
  SkillDistributionReviewRequest,
} from "@agentshub/shared/types";

import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useSkillDistributionReviewStore } from "../../stores/skill/distribution-review.store";

/**
 * Confirmation dialog for the distribution gate: shows the deterministic
 * preflight verdict and, on confirm, retries the install with an approval
 * bound to the reviewed fingerprint.
 * 分发门禁确认对话框：展示确定性预检结论，确认后以绑定已复核指纹的批准
 * 重试安装。
 */
export function SkillDistributionReviewDialog() {
  const { t } = useTranslation();
  const request = useSkillDistributionReviewStore((s) => s.request);
  const clearRequest = useSkillDistributionReviewStore((s) => s.clearRequest);

  if (!request) return null;

  const install = async (): Promise<void> => {
    const api = (
      window as unknown as {
        api?: {
          skill?: {
            installMdSymlink?: (
              skillId: string,
              content: string,
              platformId: string,
              options?: unknown,
            ) => Promise<unknown>;
            installMd?: (
              skillId: string,
              content: string,
              platformId: string,
              options?: unknown,
            ) => Promise<unknown>;
            export: (
              id: string,
              format: string,
            ) => Promise<string>;
          };
        };
      }
    ).api;
    const mode: SkillInstallMode =
      // Reviews arrive per install attempt; the retry preserves the user's
      // chosen install mode via the request payload set by the hook.
      // 复核按安装尝试到达；重试通过 hook 写入请求载荷保留用户选择的模式。
      (request as SkillDistributionReviewRequest & { mode?: SkillInstallMode })
        .mode ?? "symlink";
    try {
      const content = (await api?.skill?.export(request.skillId, "skillmd")) ?? "";
      const options = {
        distributionApproval: { fingerprint: request.fingerprint },
      };
      if (mode === "copy") {
        await api?.skill?.installMd?.(
          request.skillId,
          content,
          request.platformId,
          options,
        );
      } else {
        await api?.skill?.installMdSymlink?.(
          request.skillId,
          content,
          request.platformId,
          options,
        );
      }
      window.dispatchEvent(new CustomEvent("skill-library:rescanned"));
    } finally {
      clearRequest();
    }
  };

  return (
    <ConfirmDialog
      isOpen
      onClose={clearRequest}
      onConfirm={() => void install()}
      title={t("skill.distributionReview.title")}
      message={
        <div className="space-y-2 text-sm">
          <div className="flex items-start gap-2">
            <ShieldAlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>{t("skill.distributionReview.summary")}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("skill.distributionReview.skillLabel", {
              name: request.skillName,
              platform: request.platformId,
            })}
          </p>
          <p className="text-xs text-muted-foreground">{request.summary}</p>
          {request.findings.length > 0 ? (
            <ul className="list-disc pl-4 text-xs text-muted-foreground">
              {request.findings.slice(0, 5).map((finding) => (
                <li key={finding.code}>
                  {finding.title ?? finding.code}
                  {finding.filePath ? ` (${finding.filePath})` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {t("skill.distributionReview.confirmHint")}
          </p>
        </div>
      }
      confirmText={t("skill.distributionReview.confirm")}
      cancelText={t("common.cancel")}
      variant="destructive"
    />
  );
}
