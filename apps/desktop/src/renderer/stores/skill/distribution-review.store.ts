import { create } from "zustand";

import type { SkillDistributionReviewRequest } from "@agentshub/shared/types";

interface SkillDistributionReviewState {
  /** Newest review request; one at a time, latest wins. */
  request: SkillDistributionReviewRequest | null;
  setRequest: (request: SkillDistributionReviewRequest) => void;
  clearRequest: () => void;
}

/**
 * Holds the distribution gate's review request so a single mounted dialog
 * can serve every install surface (detail page, quick install, batch).
 * 保存分发门禁的复核请求，让一个挂载的对话框服务所有安装入口。
 */
export const useSkillDistributionReviewStore =
  create<SkillDistributionReviewState>((set) => ({
    request: null,
    setRequest: (request) => set({ request }),
    clearRequest: () => set({ request: null }),
  }));
