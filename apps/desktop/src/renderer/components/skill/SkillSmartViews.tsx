import { Suspense, lazy } from "react";
import { useTranslation } from "react-i18next";
import { InboxIcon } from "lucide-react";

import { Spinner } from "../ui/Spinner";
import { SkillViewTransition } from "./SkillViewTransition";

/**
 * Lazy branches and shared lazy parts for the Skills surfaces.
 * Extracted from SkillManager / SkillFullDetailPage to keep those modules
 * within their size budgets.
 */

export const LazySkillFullDetailPage = lazy(() =>
  import("./SkillFullDetailPage").then((m) => ({
    default: m.SkillFullDetailPage,
  })),
);
export const LazySkillStore = lazy(() =>
  import("./SkillStore").then((m) => ({ default: m.SkillStore })),
);
export const LazySkillProjectsView = lazy(() =>
  import("./SkillProjectsView").then((m) => ({
    default: m.SkillProjectsView,
  })),
);
export const LazySkillAgentsView = lazy(() =>
  import("./SkillAgentsView").then((m) => ({ default: m.SkillAgentsView })),
);
export const LazySkillScanPreview = lazy(() =>
  import("./SkillScanPreview").then((m) => ({ default: m.SkillScanPreview })),
);
export const LazySkillBatchDeployDialog = lazy(() =>
  import("./SkillBatchDeployDialog").then((m) => ({
    default: m.SkillBatchDeployDialog,
  })),
);
export const LazySkillBatchUpdateDialog = lazy(() =>
  import("./SkillBatchUpdateDialog").then((m) => ({
    default: m.SkillBatchUpdateDialog,
  })),
);
export const LazySkillBatchTagDialog = lazy(() =>
  import("./SkillBatchTagDialog").then((m) => ({
    default: m.SkillBatchTagDialog,
  })),
);
export const LazyEditSkillModal = lazy(() =>
  import("./EditSkillModal").then((module) => ({
    default: module.EditSkillModal,
  })),
);
export const LazySkillMyReposView = lazy(() =>
  import("./SkillMyReposView").then((m) => ({
    default: m.SkillMyReposView,
  })),
);

/** Drop-import overlay extracted from SkillManager. */
export function SkillDropImportOverlay({ active }: { active: boolean }) {
  const { t } = useTranslation();
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-background/70 backdrop-blur-sm">
      <div className="mx-6 w-full max-w-2xl rounded-3xl border border-primary/30 bg-background/95 px-8 py-10 shadow-2xl">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-white shadow-lg shadow-primary/25">
            <InboxIcon className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <div className="text-lg font-semibold text-foreground">
              {t("skill.dropImportTitle", "Drop skills to import")}
            </div>
            <div className="text-sm leading-6 text-muted-foreground">
              {t(
                "skill.dropImportDesc",
                "Drop a skill folder or a file named SKILL.md here to open the existing scan preview and import flow.",
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const SkillIndexView = lazy(() =>
  import("./SkillIndexView").then((m) => ({ default: m.SkillIndexView })),
);
const WorkflowManager = lazy(() =>
  import("./WorkflowManager").then((m) => ({ default: m.WorkflowManager })),
);

const SPINNER_FALLBACK = (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

export function SkillIndexViewBranch({
  onOpenSkill,
}: {
  onOpenSkill: (skillId: string) => void;
}) {
  return (
    <SkillViewTransition viewKey="index">
      <Suspense fallback={SPINNER_FALLBACK}>
        <SkillIndexView onOpenSkill={onOpenSkill} />
      </Suspense>
    </SkillViewTransition>
  );
}

export function WorkflowViewBranch() {
  return (
    <SkillViewTransition viewKey="workflows">
      <Suspense fallback={SPINNER_FALLBACK}>
        <WorkflowManager />
      </Suspense>
    </SkillViewTransition>
  );
}

export function SkillMyReposViewBranch() {
  return (
    <SkillViewTransition viewKey="my-repos">
      <Suspense fallback={SPINNER_FALLBACK}>
        <LazySkillMyReposView />
      </Suspense>
    </SkillViewTransition>
  );
}
