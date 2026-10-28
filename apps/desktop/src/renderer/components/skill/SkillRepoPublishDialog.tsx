import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  FilePlusIcon,
  FileMinusIcon,
  FilePenIcon,
  Loader2Icon,
  UploadIcon,
} from "lucide-react";

import type {
  Skill,
  SkillRepoPublishFileChange,
  SkillRepoPublishPreview,
  SkillRepoPublishProgressDetail,
} from "@agentshub/shared/types";

import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { useSkillStore } from "../../stores/skill.store";

type PublishStage = "previewing" | "ready" | "publishing" | "done";

function ChangeIcon({ status }: { status: SkillRepoPublishFileChange["status"] }) {
  if (status === "added") {
    return <FilePlusIcon aria-hidden="true" className="h-3.5 w-3.5 text-green-500" />;
  }
  if (status === "deleted") {
    return <FileMinusIcon aria-hidden="true" className="h-3.5 w-3.5 text-destructive" />;
  }
  return <FilePenIcon aria-hidden="true" className="h-3.5 w-3.5 text-amber-500" />;
}

const PHASE_LABEL_KEYS: Record<
  SkillRepoPublishProgressDetail["phase"],
  [string, string]
> = {
  cloning: ["skill.repoPublishPhaseCloning", "正在拉取仓库…"],
  comparing: ["skill.repoPublishPhaseComparing", "正在比对差异…"],
  committing: ["skill.repoPublishPhaseCommitting", "正在创建提交…"],
  pushing: ["skill.repoPublishPhasePushing", "正在推送…"],
};

/**
 * Review dialog for syncing a locally modified skill back to its GitHub
 * repository: preview the file diff, edit the commit message, then confirm
 * the push. Progress phases stream over the publish progress channel.
 */
export function SkillRepoPublishDialog({
  skill,
  isConflict,
  onClose,
}: {
  skill: Skill;
  isConflict: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const previewSkillRepoPublish = useSkillStore(
    (state) => state.previewSkillRepoPublish,
  );
  const publishSkillToRepo = useSkillStore((state) => state.publishSkillToRepo);
  const isInFlight = Boolean(
    useSkillStore((state) => state.repoPublishInFlight[skill.id]),
  );
  const [stage, setStage] = useState<PublishStage>("previewing");
  const [preview, setPreview] = useState<SkillRepoPublishPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<
    SkillRepoPublishProgressDetail["phase"] | null
  >(null);
  const [message, setMessage] = useState(`Update skill ${skill.name}`);
  const [resultSha, setResultSha] = useState<string | null>(null);
  const requestIdRef = useRef(
    `repo-publish-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );

  useEffect(() => {
    let disposed = false;
    setStage("previewing");
    setPreview(null);
    setError(null);
    setResultSha(null);
    setPhase(null);
    previewSkillRepoPublish(skill.id)
      .then((nextPreview) => {
        if (!disposed) setPreview(nextPreview);
      })
      .catch((previewError: unknown) => {
        if (!disposed) {
          setError(
            previewError instanceof Error
              ? previewError.message
              : String(previewError),
          );
        }
      })
      .finally(() => {
        if (!disposed) setStage((current) => (current === "previewing" ? "ready" : current));
      });
    return () => {
      disposed = true;
    };
  }, [previewSkillRepoPublish, skill.id]);

  useEffect(() => {
    if (stage !== "publishing") return;
    const unsubscribe = window.api.skill.onRepoPublishProgress((progress) => {
      if (progress.requestId === requestIdRef.current) {
        setPhase(progress.phase);
      }
    });
    return unsubscribe;
  }, [stage]);

  const upToDate = preview?.upToDate ?? false;
  const canConfirm = Boolean(preview) && !upToDate && stage === "ready" && !error;

  const handlePublish = async () => {
    setStage("publishing");
    setError(null);
    try {
      const result = await publishSkillToRepo(skill.id, {
        message,
        requestId: requestIdRef.current,
      });
      if (result.pushed) {
        setResultSha(result.commitSha);
        setStage("done");
      } else {
        onClose();
      }
    } catch (publishError) {
      setError(
        publishError instanceof Error
          ? publishError.message
          : String(publishError),
      );
      setStage("ready");
    }
  };

  return (
    <Modal
      isOpen
      onClose={stage === "publishing" ? () => {} : onClose}
      title={t("skill.repoPublishTitle", "同步到仓库")}
      subtitle={skill.name}
      size="lg"
    >
      <div className="space-y-4">
        {isConflict && stage !== "done" ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
            <AlertTriangleIcon
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
            />
            <p>
              {t(
                "skill.repoPublishConflictWarning",
                "远程分支也有更新，推送可能被拒绝。建议先执行「检查更新」合并远程变更。",
              )}
            </p>
          </div>
        ) : null}

        {stage === "previewing" || stage === "publishing" ? (
          <div className="flex items-center gap-3 py-8 text-sm text-muted-foreground">
            <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
            {stage === "publishing" && phase
              ? t(PHASE_LABEL_KEYS[phase][0], PHASE_LABEL_KEYS[phase][1])
              : t(
                  "skill.repoPublishPreviewing",
                  "正在比对本地与仓库…",
                )}
          </div>
        ) : null}

        {error ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {preview && stage !== "previewing" ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {preview.repositoryUrl} · {preview.branch}
              {preview.directory ? ` · ${preview.directory}` : ""}
            </p>
            {upToDate ? (
              <div className="flex items-center gap-2 rounded-lg border border-green-500/40 bg-green-500/10 p-3 text-sm text-foreground">
                <CheckCircle2Icon
                  aria-hidden="true"
                  className="h-4 w-4 text-green-500"
                />
                {t(
                  "skill.repoPublishUpToDate",
                  "本地与仓库内容一致，无需推送。",
                )}
              </div>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                {preview.changes.map((change) => (
                  <li
                    key={`${change.status}:${change.path}`}
                    className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-accent/50"
                  >
                    <ChangeIcon status={change.status} />
                    <span className="truncate font-mono">{change.path}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {stage === "done" ? (
          <div className="flex items-center gap-2 rounded-lg border border-green-500/40 bg-green-500/10 p-3 text-sm text-foreground">
            <CheckCircle2Icon aria-hidden="true" className="h-4 w-4 text-green-500" />
            <span className="truncate">
              {t("skill.repoPublishDone", "已推送到仓库")}
              {resultSha ? ` · ${resultSha.slice(0, 7)}` : ""}
            </span>
          </div>
        ) : null}

        {canConfirm ? (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t("skill.repoPublishMessageLabel", "提交信息")}
            </span>
            <input
              type="text"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className="w-full px-3 py-2 text-sm bg-accent/50 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50"
            />
          </label>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {stage === "done"
              ? t("common.close", "关闭")
              : t("common.cancel", "取消")}
          </Button>
          {stage !== "done" ? (
            <Button
              onClick={() => void handlePublish()}
              disabled={!canConfirm || isInFlight}
            >
              {stage === "publishing" ? (
                <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <UploadIcon aria-hidden="true" className="h-4 w-4" />
              )}
              {t("skill.repoPublishConfirm", "推送到仓库")}
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
