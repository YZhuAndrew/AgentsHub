import * as fs from "fs/promises";
import path from "path";
import type { Skill } from "@agentshub/shared/types";
import { getErrorCode } from "./skill-installer-internal";
import {
  copyRepoByPathToDirectory,
  getManagedContainerPathForSkill,
  initializeManagedVariantContainer,
} from "./skill-installer-repo";

type ManagedSkillIdentity = Pick<
  Skill,
  | "id"
  | "name"
  | "source_id"
  | "source_url"
  | "directory_fingerprint"
  | "logical_name"
  | "variant_key"
>;

// The journal-and-replace machinery (beginManagedRepoReplacement) retired
// with DES-SKL-017's git-source retirement; the copy import path below is
// the surviving direct copy into the managed container.
// 日志加整目录替换的机器已随 DES-SKL-017 的 git 来源退役退役；下面保留
// 的是直接复制进托管容器的导入路径。
async function assertSourceDirectory(sourceDir: string): Promise<void> {
  const sourceStat = await fs.stat(sourceDir).catch((error: unknown) => {
    if (getErrorCode(error) === "ENOENT") {
      throw new Error(
        `Invalid sourceDir: directory does not exist: ${sourceDir}`,
      );
    }
    throw error;
  });
  if (!sourceStat.isDirectory()) {
    throw new Error(`Invalid sourceDir: not a directory: ${sourceDir}`);
  }
}

export async function saveToLocalRepoBySkillId(
  skillOrId: string | ManagedSkillIdentity,
  sourceDir: string,
  _mode: "copy" | "symlink" = "copy",
): Promise<string> {
  const skill =
    typeof skillOrId === "string"
      ? ({ id: skillOrId, name: skillOrId } as ManagedSkillIdentity)
      : skillOrId;
  await assertSourceDirectory(sourceDir);
  const containerDir = await getManagedContainerPathForSkill(skill);
  await initializeManagedVariantContainer(skill, containerDir);
  return copyRepoByPathToDirectory(sourceDir, "repo", containerDir, {
    ifExists: "overwrite",
  });
}
