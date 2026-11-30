import type { Database } from "@agentshub/db";
import { setSkillLibraryDbAccessor } from "../services/skill-library-resolve";

import type { SkillDB } from "../database/skill";
import { registerSkillCrudHandlers } from "./skill/crud-handlers";
import { registerSkillExternalEditorHandlers } from "./skill/external-editor-handlers";
import { registerSkillLibraryHandlers } from "./skill/library-handlers";
import { registerSkillLocalRepoHandlers } from "./skill/local-repo-handlers";
import { registerSkillPlatformHandlers } from "./skill/platform-handlers";
import { registerSkillPackageOperationHandlers } from "./skill/package-operation-handlers";
import { registerSkillRepoPublishHandlers } from "./skill/repo-publish-handlers";
import { registerSkillVersionHandlers } from "./skill/version-handlers";
import { registerSkillAnalysisHandlers } from "./skill/analysis-handlers";

/**
 * Register Skill-related IPC handlers.
 * Keep the public channel surface stable while organizing handlers by domain.
 */
export function registerSkillIPC(db: SkillDB, rawDb?: Database.Database): void {
  const context = { db };

  registerSkillCrudHandlers(context);
  registerSkillPlatformHandlers(context);
  registerSkillLocalRepoHandlers(context);
  registerSkillPackageOperationHandlers(context);
  registerSkillRepoPublishHandlers(context);
  registerSkillExternalEditorHandlers();
  registerSkillVersionHandlers(context);
  registerSkillAnalysisHandlers(context);
  // Skill library handlers work on the raw adapter (settings table + index
  // projection), so they are only registered when the raw handle is present.
  // 技能库处理器直接操作原始适配器（settings 表与索引投影），因此仅在提供
  // 原始句柄时注册。
  if (rawDb) {
    registerSkillLibraryHandlers({ db: rawDb });
    setSkillLibraryDbAccessor(() => rawDb);
  } else {
    setSkillLibraryDbAccessor(null);
  }
}
