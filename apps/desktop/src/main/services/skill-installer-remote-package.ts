import * as fs from "fs/promises";
import * as path from "path";
import type {
  SkillPackageSnapshot,
  Skill,
  SkillSafetyReport,
} from "@agentshub/shared/types";
import { computeSkillPackageFingerprintV1Sync } from "@agentshub/shared/utils/skill-source-update";
import { sanitizeSkillPackageSourceUrl } from "@agentshub/core/skills/package-operation";
import { extractSkillZipArchive } from "./skill-archive-extractor";
import { resolveSingleSkillDirFromRepo, resolveSkillDirFromRepo } from "./skill-installer-discovery";
import {
  getSkillsDirAccessor,
  initSkillsDir,
} from "./skill-installer-internal";
import {
  copyRepoByPathToDirectory,
  readLocalRepoFileBuffersByPath,
} from "./skill-installer-repo";
import { saveToLocalRepoBySkillId } from "./skill-installer-replacement";
import { fetchRemoteBytes } from "./skill-installer-remote";
import {
  assertStagedRemoteSkillPackageSafe,
  type RemoteSkillPackageSafetyScanOptions,
} from "./skill-update-safety";
import { validateMaterializedSkillPackage } from "./skill-package-validation";
import { readSkillPackageSnapshotFromValidatedDirectory } from "./skill-package-snapshot";

export type RemotePackageSkill = Pick<
  Skill,
  | "id"
  | "name"
  | "source_id"
  | "source_url"
  | "source_directory"
  | "directory_fingerprint"
  | "logical_name"
  | "variant_key"
>;

export interface RemoteZipPackageOptions {
  zipUrl: string;
  safetyScan?: RemoteSkillPackageSafetyScanOptions;
  approvedPackageFingerprint?: string;
  targetRootDir?: string;
  onSafetyReport?: (report: SkillSafetyReport) => void;
}

export interface RemoteZipSnapshotOptions {
  zipUrl: string;
}

function buildRemoteZipSourceKey(
  skill: RemotePackageSkill,
  zipUrl: string,
): string {
  if (skill.source_id?.trim()) return skill.source_id.trim();
  try {
    const url = new URL(zipUrl);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return `zip:${url.toString()}`;
  } catch {
    return `zip:skill:${skill.id}`;
  }
}

async function computePackageFingerprint(skillDir: string): Promise<string> {
  const files = await readLocalRepoFileBuffersByPath(skillDir);
  return computeSkillPackageFingerprintV1Sync(files).fingerprint;
}

async function persistStagedPackage(
  skill: RemotePackageSkill,
  skillDir: string,
  targetRootDir?: string,
): Promise<string> {
  if (targetRootDir) {
    return copyRepoByPathToDirectory(skillDir, "repo", targetRootDir, {
      ifExists: "error",
    });
  }
  return saveToLocalRepoBySkillId(skill, skillDir, "copy");
}

async function withRemoteZipSkillPackage<T>(
  options: RemoteZipSnapshotOptions,
  fetchArchive: (url: string) => Promise<Uint8Array>,
  resolveSkillDirectory: (extractDir: string) => Promise<string>,
  readPackage: (skillDir: string, zipUrl: string) => Promise<T>,
): Promise<T> {
  await initSkillsDir();
  const zipUrl = options.zipUrl?.trim();
  if (!zipUrl) throw new Error("Remote skill package URL is required");
  const tempRoot = await fs.mkdtemp(
    path.join(getSkillsDirAccessor(), ".remote-zip-"),
  );
  const extractDir = path.join(tempRoot, "package");

  try {
    await extractSkillZipArchive(await fetchArchive(zipUrl), extractDir);
    const skillDir = await resolveSkillDirectory(extractDir);
    await validateMaterializedSkillPackage(skillDir);
    return await readPackage(skillDir, zipUrl);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

/** Download and return one exact ZIP package snapshot. */
export async function getRemoteZipSkillPackageSnapshot(
  options: RemoteZipSnapshotOptions,
  fetchArchive: (url: string) => Promise<Uint8Array> = fetchRemoteBytes,
): Promise<SkillPackageSnapshot> {
  return withRemoteZipSkillPackage(
    options,
    fetchArchive,
    resolveSingleSkillDirFromRepo,
    async (skillDir) =>
      readSkillPackageSnapshotFromValidatedDirectory(skillDir),
  );
}

/**
 * Retired by DES-SKL-017's git-source retirement; still used by the
 * lifecycle remote-zip path for pre-library installs kept one release
 * cycle per the 2026-12-02 user decision on T-SKL-084 scope.
 * 按 DES-SKL-017 的 git 来源退役保留 zip 侧：迁移前安装仍经 lifecycle
 * 的 remote-zip 路径使用（T-SKL-084 范围 2026-12-02 用户决策）。
 */
export async function saveRemoteZipSkillPackage(
  skill: RemotePackageSkill,
  options: RemoteZipPackageOptions,
  fetchArchive: (url: string) => Promise<Uint8Array> = fetchRemoteBytes,
): Promise<string> {
  return withRemoteZipSkillPackage(
    options,
    fetchArchive,
    (extractDir) => resolveSkillDirFromRepo(extractDir, skill),
    async (skillDir, zipUrl) => {
      const packageFingerprint = await computePackageFingerprint(skillDir);
      const safetyReport = await assertStagedRemoteSkillPackageSafe({
        skill,
        skillDir,
        sourceUrl: sanitizeSkillPackageSourceUrl(zipUrl),
        safetyScan: options.safetyScan,
        packageFingerprint,
        approvedPackageFingerprint: options.approvedPackageFingerprint,
        sourceKey: buildRemoteZipSourceKey(skill, zipUrl),
      });
      if (safetyReport) options.onSafetyReport?.(safetyReport);
      return await persistStagedPackage(skill, skillDir, options.targetRootDir);
    },
  );
}
