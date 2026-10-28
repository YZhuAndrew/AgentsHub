import type { SkillDB } from "../database/skill";
import { registerSkillCrudHandlers } from "./skill/crud-handlers";
import { registerSkillExternalEditorHandlers } from "./skill/external-editor-handlers";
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
export function registerSkillIPC(db: SkillDB): void {
  const context = { db };

  registerSkillCrudHandlers(context);
  registerSkillPlatformHandlers(context);
  registerSkillLocalRepoHandlers(context);
  registerSkillPackageOperationHandlers(context);
  registerSkillRepoPublishHandlers(context);
  registerSkillExternalEditorHandlers();
  registerSkillVersionHandlers(context);
  registerSkillAnalysisHandlers(context);
}
