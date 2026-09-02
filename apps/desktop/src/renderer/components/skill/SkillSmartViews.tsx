import { Suspense, lazy } from "react";

import { Spinner } from "../ui/Spinner";
import { SkillViewTransition } from "./SkillViewTransition";

/**
 * Lazy branches for the newer Skills sub-views ("index" and "workflows").
 * Extracted from SkillManager to keep that module within its size budget.
 */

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
