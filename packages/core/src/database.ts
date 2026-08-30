import {
  DatabaseAdapter,
  closeDatabase,
  getDatabase,
  initDatabase as dbInit,
  isDatabaseEmpty,
  SCHEMA,
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
} from "@agentshub/db";
import type { InitDatabaseHooks } from "@agentshub/db";

import { getDataDir, getDatabasePath, getUserDataPath } from "./runtime-paths";
import { recoverCanonicalResourcePublications } from "./resource-bundle-publication";
import { repairSkillSourceIdentities } from "./skill-source-identity-repair";
import { assertStorageMaintenanceAvailable } from "./storage-maintenance-intent";
import { CanonicalSkillDB } from "./canonical-skill-db";
import { CanonicalRuleDB } from "./canonical-rule-db";
import {
  CanonicalFolderDB,
  CanonicalPromptDB,
  CanonicalPromptOutputFormatDB,
  CanonicalPromptRelationDB,
} from "./canonical-prompt-graph-db";
import { getRuntimeStorageContext } from "./runtime-paths";
import {
  hasCanonicalWorkspaceReconcileCompleted,
  markCanonicalWorkspaceReconcileCompleted,
} from "./canonical-workspace-reconcile-memo";

export function initDatabase(
  hooks?: InitDatabaseHooks,
): DatabaseAdapter.Database {
  assertStorageMaintenanceAvailable(getUserDataPath());
  recoverCanonicalResourcePublications(getDataDir());
  const database = dbInit(getDatabasePath(), hooks);
  // Idempotent: clears legacy repo-level installed-source identities that
  // block sibling skills from ever updating (see skill-source-identity-repair).
  repairSkillSourceIdentities(database);
  const dataRoot = getDataDir();
  if (
    getRuntimeStorageContext().localAuthority === "canonical-files" &&
    !hasCanonicalWorkspaceReconcileCompleted(dataRoot)
  ) {
    new CanonicalSkillDB(database).reconcileCanonicalWorkspaces();
    new CanonicalRuleDB(database).reconcileCanonicalWorkspaces();
    markCanonicalWorkspaceReconcileCompleted(dataRoot);
  }
  return database;
}

export { resetCanonicalWorkspaceReconcileMemo } from "./canonical-workspace-reconcile-memo";

export {
  closeDatabase,
  DatabaseAdapter,
  getDatabase,
  isDatabaseEmpty,
  SCHEMA,
  SCHEMA_INDEXES,
  SCHEMA_TABLES,
};

export { CanonicalSkillDB as SkillDB };
export { CanonicalRuleDB as RuleDB };
export { CanonicalPromptDB as PromptDB };
export { CanonicalFolderDB as FolderDB };
export { CanonicalPromptRelationDB as PromptRelationDB };
export { CanonicalPromptOutputFormatDB as PromptOutputFormatDB };
