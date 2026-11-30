import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  discoverSkillLibrary,
  getUserDataPath,
  reconcileSkillLibraryIndex,
  validateSkillLibraryRoot,
  type SkillLibraryPick,
  type SkillLibraryRootValidationContext,
} from "@agentshub/core";
import { SkillLibraryDB } from "@agentshub/db";
import type { Database } from "@agentshub/db";
import { SKILL_PLATFORMS } from "@agentshub/shared/constants/platforms";
import { normalizeSkillLibraryRoots } from "@agentshub/shared/utils/skill-library-roots";
import type {
  CustomAgentConfig,
  SkillLibraryOperationResult,
  SkillLibraryRescanSummary,
  SkillLibraryRoot,
} from "@agentshub/shared/types";


import { getPlatformSkillsDir } from "./skill-installer-utils";
import { scheduleSafetyScan } from "./skill-distribute-guard";

const SETTINGS_KEY = "skillLibraryRoots";
const SHARED_AGENT_SKILLS_DIR = path.join(os.homedir(), ".agents", "skills");

export type SkillLibraryValidationContextProvider = () => SkillLibraryRootValidationContext;

function readSettingsValue(db: Database.Database, key: string): unknown {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  if (!row) return undefined;
  try {
    return JSON.parse(row.value);
  } catch {
    return undefined;
  }
}

/** Read and normalize the persisted skill library root list. */
export function readSkillLibraryRoots(db: Database.Database): SkillLibraryRoot[] {
  return normalizeSkillLibraryRoots(readSettingsValue(db, SETTINGS_KEY));
}

function persistSkillLibraryRoots(
  db: Database.Database,
  roots: SkillLibraryRoot[],
): void {
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    SETTINGS_KEY,
    JSON.stringify(roots),
  );
}

function readCustomAgentSkillDirs(db: Database.Database): string[] {
  const customAgents = readSettingsValue(db, "customAgents");
  if (!Array.isArray(customAgents)) return [];
  const dirs: string[] = [];
  for (const agent of customAgents as CustomAgentConfig[]) {
    if (!agent || typeof agent.rootPath !== "string" || !agent.rootPath) {
      continue;
    }
    dirs.push(
      path.join(agent.rootPath, agent.skillsRelativePath ?? "skills"),
    );
  }
  return dirs;
}

function makeRootId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let suffix = "";
  for (let index = 0; index < 10; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `lib_${suffix}`;
}

/**
 * Default validation context: the AgentsHub data root plus every known
 * platform skills directory (built-ins, the shared ~/.agents/skills target,
 * and user-defined custom agents). Injected providers may narrow this for
 * tests or for validated-by-caller flows.
 */
export function buildSkillLibraryValidationContext(
  db: Database.Database,
): SkillLibraryRootValidationContext {
  const platformDirs: string[] = [];
  const platformNames = new Map<string, string>();
  for (const platform of SKILL_PLATFORMS) {
    try {
      const dir = getPlatformSkillsDir(platform);
      platformDirs.push(dir);
      platformNames.set(dir, platform.id);
    } catch {
      // A platform whose root cannot be resolved cannot collide either.
    }
  }
  platformDirs.push(SHARED_AGENT_SKILLS_DIR);
  platformNames.set(SHARED_AGENT_SKILLS_DIR, "agent-skills-global");
  for (const dir of readCustomAgentSkillDirs(db)) {
    platformDirs.push(dir);
    platformNames.set(dir, "custom-agent");
  }

  return {
    dataRoot: getUserDataPath(),
    platformSkillDirs: platformDirs,
    platformNames,
  };
}

function readPicks(db: Database.Database): SkillLibraryPick[] {
  return db
    .prepare(
      "SELECT root_id AS rootId, repo_path AS repoPath, skill_path AS skillPath FROM skill_library_picks",
    )
    .all() as SkillLibraryPick[];
}

/** Discover + reconcile every configured root and summarize the outcome. */
export function rescanSkillLibrary(
  db: Database.Database,
  roots?: SkillLibraryRoot[],
): SkillLibraryRescanSummary {
  const effectiveRoots = roots ?? readSkillLibraryRoots(db);
  const scan = discoverSkillLibrary(effectiveRoots, readPicks(db));
  const libraryDb = new SkillLibraryDB(db);
  const reconcile = reconcileSkillLibraryIndex(libraryDb, scan);

  // Newly indexed skills get a background preflight so the distribution
  // gate has a verdict ready before the first install attempt.
  // 新纳入的技能调度后台预检，让分发门禁在首次安装前就有结论。
  for (const skillId of reconcile.created) {
    const row = libraryDb.getLibraryRowById(skillId);
    const root = effectiveRoots.find((candidate) => candidate.id === row?.library_root_id);
    if (!row || !root) continue;
    const repoPath = resolveSkillRepoPath(root.path, row.library_path);
    scheduleSafetyScan(db, skillId, repoPath, row.content ?? "");
  }

  return {
    scannedAt: scan.scannedAt,
    durationMs: scan.durationMs,
    counts: {
      entries: scan.entries.length,
      created: reconcile.created.length,
      moved: reconcile.moved.length,
      markedMissing: reconcile.markedMissing.length,
      markedUnavailable: reconcile.markedUnavailable.length,
      ambiguous: reconcile.ambiguous.length,
      unrecognized: scan.unrecognized.length,
      unparsable: scan.unparsable.length,
    },
    byRoot: scan.roots,
  };
}

function failure(
  errorCode: string,
  detail: string,
): SkillLibraryOperationResult {
  return { ok: false, errorCode, detail };
}

/** Validate and add a skill library root; on success triggers one rescan. */
export function addSkillLibraryRoot(
  db: Database.Database,
  candidatePath: unknown,
  validationContext?: SkillLibraryRootValidationContext,
): SkillLibraryOperationResult {
  if (typeof candidatePath !== "string" || candidatePath.trim() === "") {
    return failure(
      "invalid-input",
      "Skill library root must be a non-empty path string",
    );
  }
  const roots = readSkillLibraryRoots(db);
  const validation = validateSkillLibraryRoot(
    candidatePath,
    roots,
    validationContext ?? buildSkillLibraryValidationContext(db),
  );
  if (validation.valid === false) {
    return failure(validation.errorCode, validation.detail);
  }
  const nextRoots: SkillLibraryRoot[] = [
    ...roots,
    {
      id: makeRootId(),
      path: candidatePath,
      addedAt: new Date().toISOString(),
    },
  ];
  persistSkillLibraryRoots(db, nextRoots);
  const summary = rescanSkillLibrary(db, nextRoots);
  return { ok: true, roots: nextRoots, summary };
}

/** Remove a root from the list (files are never touched) and rescan. */
export function removeSkillLibraryRoot(
  db: Database.Database,
  rootId: unknown,
): SkillLibraryOperationResult {
  if (typeof rootId !== "string" || rootId.trim() === "") {
    return failure("invalid-input", "Skill library root id must be a string");
  }
  const roots = readSkillLibraryRoots(db);
  const nextRoots = roots.filter((root) => root.id !== rootId);
  if (nextRoots.length === roots.length) {
    return failure("unknown-root", `Unknown skill library root: ${rootId}`);
  }
  persistSkillLibraryRoots(db, nextRoots);
  const summary = rescanSkillLibrary(db, nextRoots);
  return { ok: true, roots: nextRoots, summary };
}

/** Move a root to the front of the list, making it the default target. */
export function setDefaultSkillLibraryRoot(
  db: Database.Database,
  rootId: unknown,
): SkillLibraryOperationResult {
  if (typeof rootId !== "string" || rootId.trim() === "") {
    return failure("invalid-input", "Skill library root id must be a string");
  }
  const roots = readSkillLibraryRoots(db);
  const target = roots.find((root) => root.id === rootId);
  if (!target) {
    return failure("unknown-root", `Unknown skill library root: ${rootId}`);
  }
  const nextRoots = [target, ...roots.filter((root) => root.id !== rootId)];
  persistSkillLibraryRoots(db, nextRoots);
  return { ok: true, roots: nextRoots };
}

function resolveSkillRepoPath(
  rootPath: string,
  libraryPath: string,
): string | null {
  if (!libraryPath) return null;
  const candidate = path.join(rootPath, ...libraryPath.split("/"));
  return fs.existsSync(candidate) ? candidate : null;
}
