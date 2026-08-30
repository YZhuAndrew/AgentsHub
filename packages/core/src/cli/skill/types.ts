import type { SkillDB } from "@agentshub/db";
import type { SkillPlatform } from "@agentshub/shared/constants/platforms";
import type {
  ScannedSkill,
  SkillFileSnapshot,
  SkillLocalFileEntry,
  SkillLocalFileTreeEntry,
  SkillSafetyReport,
  SkillSafetyScanInput,
} from "@agentshub/shared/types";
import type { FetchLike } from "./install";

export interface CliSkillService {
  createVersion(
    skillDb: SkillDB,
    skillId: string,
    note?: string,
  ): Promise<import("@agentshub/shared/types").SkillVersion | null>;
  deleteLocalFile(
    skillDb: SkillDB,
    skillId: string,
    relativePath: string,
  ): Promise<void>;
  deleteRepoByPath(absolutePath: string): Promise<void>;
  deleteVersion(
    skillDb: SkillDB,
    skillId: string,
    versionId: string,
  ): Promise<boolean>;
  detectInstalledPlatforms(): Promise<string[]>;
  exportAsJson(skill: import("@agentshub/shared/types").Skill): string;
  exportAsSkillMd(skill: import("@agentshub/shared/types").Skill): string;
  getSupportedPlatforms(): SkillPlatform[];
  getSkillMdInstallStatus(
    skillName: string,
    skillId?: string,
  ): Promise<Record<string, boolean>>;
  installFromSource(
    source: string,
    skillDb: SkillDB,
    options?: { name?: string },
  ): Promise<string>;
  installSkillMd(
    skillDb: SkillDB,
    skillName: string,
    skillMdContent: string,
    platformId: string,
    skillId?: string,
  ): Promise<void>;
  installSkillToProject(
    skillDb: SkillDB,
    skillId: string,
    options: {
      projectRoot?: string;
      targetRootDir?: string;
      mode?: "copy" | "symlink";
      ifExists?: "skip" | "overwrite" | "error";
    },
  ): Promise<{
    status: "installed" | "updated" | "skipped";
    skillId: string;
    skillName: string;
    projectRoot: string;
    targetRootDir: string;
    skillDir: string;
    mode: "copy" | "symlink";
  }>;
  isManagedRepoPath(absolutePath: string): Promise<boolean>;
  listLocalFiles(
    skillDb: SkillDB,
    skillId: string,
  ): Promise<SkillLocalFileTreeEntry[]>;
  readCurrentFilesSnapshot(
    skillDb: SkillDB,
    skillId: string,
  ): Promise<SkillFileSnapshot[] | undefined>;
  readLocalFile(
    skillDb: SkillDB,
    skillId: string,
    relativePath: string,
  ): Promise<SkillLocalFileEntry | null>;
  renameLocalPath(
    skillDb: SkillDB,
    skillId: string,
    oldRelativePath: string,
    newRelativePath: string,
  ): Promise<void>;
  replaceRepoFiles(
    skillDb: SkillDB,
    skillId: string,
    filesSnapshot?: SkillFileSnapshot[],
  ): Promise<void>;
  rollbackVersion(
    skillDb: SkillDB,
    skillId: string,
    version: number,
  ): Promise<import("@agentshub/shared/types").Skill | null>;
  scanLocalPreview(
    customPaths?: string[],
    skillDb?: SkillDB,
  ): Promise<ScannedSkill[]>;
  scanSafety(input: SkillSafetyScanInput): Promise<SkillSafetyReport>;
  syncFromRepo(
    skillDb: SkillDB,
    skillId: string,
  ): Promise<import("@agentshub/shared/types").Skill | null>;
  updateMetadata(
    skillDb: SkillDB,
    skillId: string,
    data: import("@agentshub/shared/types").UpdateSkillParams,
  ): Promise<import("@agentshub/shared/types").Skill | null>;
  checkSourceUpdate(
    skillDb: SkillDB,
    skillId: string,
    options?: { fetchRemote?: boolean },
  ): Promise<import("@agentshub/shared/types").SkillSourceUpdateCheck>;
  uninstallSkillMd(
    skillName: string,
    platformId: string,
    skillId?: string,
  ): Promise<void>;
  writeLocalFile(
    skillDb: SkillDB,
    skillId: string,
    relativePath: string,
    content: string,
  ): Promise<void>;
  createLocalDir(
    skillDb: SkillDB,
    skillId: string,
    relativePath: string,
  ): Promise<void>;
}

export interface CliSkillServiceDeps {
  fetchImpl?: FetchLike;
  gitCloneImpl?: (url: string, destinationDir: string) => Promise<void>;
}
