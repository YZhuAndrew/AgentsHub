import fs from "fs/promises";
import type { IpcMainInvokeEvent } from "electron";
import type { SkillDB } from "../../database/skill";
import { SkillInstaller } from "../../services/skill-installer";
import { resolveLibrarySkillDirectory } from "../../services/skill-library-resolve";
import { isInternalSkillRepoEntry } from "../../services/skill-installer-repo";
import type {
  SkillFileSnapshot,
  SkillImportProgressDetail,
  SkillLocalFileEntry,
} from "@agentshub/shared/types";

export interface SkillIPCContext {
  db: SkillDB;
}

/**
 * Build a never-throwing progress emitter bound to the requesting renderer.
 * Returns `undefined` when no `requestId` is supplied (legacy callers) or the
 * event carries no sender (tests, detached frames), so progress reporting
 * degrades to a no-op without affecting the operation.
 */
export function createSkillProgressSender(
  event: IpcMainInvokeEvent,
  channel: string,
  kind: SkillImportProgressDetail["kind"],
  requestId: string | undefined,
):
  | ((detail: Omit<SkillImportProgressDetail, "kind" | "requestId">) => void)
  | undefined {
  if (!requestId || !event?.sender) return undefined;
  const sender = event.sender;
  return (detail) => {
    const payload: SkillImportProgressDetail = {
      ...detail,
      kind,
      requestId,
    };
    try {
      sender.send(channel, payload);
    } catch {
      // Renderer may be gone; progress must never affect the operation.
    }
  };
}

async function isExistingDirectory(repoPath: string): Promise<boolean> {
  try {
    const repoStat = await fs.stat(repoPath);
    return repoStat.isDirectory();
  } catch {
    return false;
  }
}

export async function ensureLocalRepoPath(
  db: SkillDB,
  skillId: string,
): Promise<string | null> {
  const skill = db.getById(skillId);
  if (!skill) return null;

  // Library mode: the row binding is authoritative even when the persisted
  // local_repo_path is stale.
  // 库模式：行绑定即权威，即使持久化的 local_repo_path 已失效。
  const libraryDir = resolveLibrarySkillDirectory(skillId);
  if (libraryDir) return libraryDir;

  if (
    skill.local_repo_path &&
    !(await SkillInstaller.isManagedRepoPath(skill.local_repo_path))
  ) {
    return (await isExistingDirectory(skill.local_repo_path))
      ? skill.local_repo_path
      : null;
  }

  const managedRepoPath = SkillInstaller.getPreferredLocalRepoPathForSkill(skill);
  const candidateRepoPath =
    skill.local_repo_path &&
    (await SkillInstaller.isManagedRepoPath(skill.local_repo_path))
      ? skill.local_repo_path
      : managedRepoPath;

  try {
    await SkillInstaller.materializeManagedRepoSymlink(candidateRepoPath);
    const candidateStat = await fs.stat(candidateRepoPath);
    if (candidateStat.isDirectory()) {
      if (skill.local_repo_path !== candidateRepoPath) {
        db.update(skillId, { local_repo_path: candidateRepoPath });
      }
      return candidateRepoPath;
    }
  } catch {
    // fall through to bootstrap from DB content
  }

  const repoContent = skill.instructions || skill.content || "";
  if (!repoContent.trim()) {
    return null;
  }

  const savedRepoPath = await SkillInstaller.saveContentToLocalRepoBySkillId(
    skill,
    repoContent,
  );
  if (skill.local_repo_path !== savedRepoPath) {
    db.update(skillId, { local_repo_path: savedRepoPath });
  }
  return savedRepoPath;
}

export async function ensureLocalRepoPathByName(
  db: SkillDB,
  skillName: string,
): Promise<string | null> {
  if (typeof skillName !== "string" || skillName.trim() === "") {
    return null;
  }

  const skill = db.getByName(skillName);
  if (!skill) {
    return null;
  }

  return ensureLocalRepoPath(db, skill.id);
}

export async function ensureLocalRepoPathBySkillId(
  db: SkillDB,
  skillId: string,
): Promise<string | null> {
  if (typeof skillId !== "string" || skillId.trim() === "") {
    return null;
  }

  return ensureLocalRepoPath(db, skillId);
}

export async function readCurrentFilesSnapshot(
  db: SkillDB,
  skillId: string,
): Promise<SkillFileSnapshot[]> {
  const ensuredRepoPath = await ensureLocalRepoPath(db, skillId);
  const skill = db.getById(skillId);
  if (!skill) return [];

  const files: SkillLocalFileEntry[] = ensuredRepoPath
    ? await SkillInstaller.readLocalRepoFilesByPath(ensuredRepoPath)
    : await SkillInstaller.readLocalRepoFiles(skill.name);

  return files
    .filter((file) => !file.isDirectory && !isInternalSkillRepoEntry(file.path))
    .map((file) => ({
      relativePath: file.path,
      content: file.content,
    }));
}

export async function replaceRepoFiles(
  db: SkillDB,
  skillId: string,
  filesSnapshot?: SkillFileSnapshot[],
): Promise<string | null> {
  if (!filesSnapshot) return null;

  const skill = db.getById(skillId);
  if (!skill) {
    throw new Error(`Skill not found: ${skillId}`);
  }

  const repoPath = await ensureLocalRepoPath(db, skillId);
  if (!repoPath) {
    throw new Error(`Unable to resolve local repo for skill: ${skillId}`);
  }
  await SkillInstaller.replaceLocalRepoFilesByPath(repoPath, filesSnapshot);
  return repoPath;
}

export async function resolveRepoPath(
  db: SkillDB,
  skillId: string,
): Promise<string | null> {
  if (typeof skillId !== "string" || skillId.trim() === "") {
    return null;
  }

  const skill = db.getById(skillId);
  if (!skill) return null;

  // Library mode: the row binding is authoritative even when the persisted
  // local_repo_path is stale.
  // 库模式：行绑定即权威，即使持久化的 local_repo_path 已失效。
  const libraryDir = resolveLibrarySkillDirectory(skillId);
  if (libraryDir) return libraryDir;

  if (
    skill.local_repo_path &&
    !(await SkillInstaller.isManagedRepoPath(skill.local_repo_path))
  ) {
    return (await isExistingDirectory(skill.local_repo_path))
      ? skill.local_repo_path
      : null;
  }

  const repoPath =
    skill.local_repo_path &&
    (await SkillInstaller.isManagedRepoPath(skill.local_repo_path))
      ? skill.local_repo_path
      : SkillInstaller.getPreferredLocalRepoPathForSkill(skill);
  try {
    await SkillInstaller.materializeManagedRepoSymlink(repoPath);
    const repoStat = await fs.stat(repoPath);
    if (repoStat.isDirectory()) {
      return repoPath;
    }
  } catch {
    return null;
  }

  return null;
}
