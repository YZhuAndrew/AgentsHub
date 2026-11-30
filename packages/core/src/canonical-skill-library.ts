import fs from "node:fs";
import path from "node:path";

import crypto from "node:crypto";

import type { Skill, SkillVersion } from "@agentshub/shared/types";
import { DEFAULT_SKILL_PACKAGE_MAX_FILE_MB } from "@agentshub/shared/types";

import {
  publishCanonicalEntries,
  recoverCanonicalEntryPublication,
} from "./canonical-entry-publication";
import { encodeCanonicalResourceDirectory } from "./canonical-resource-path";
import {
  createPortableSkillResource,
  materializeSkillResourceBundle,
  readSkillResourceBundle,
  type ReadSkillResourceResult,
  type SkillPackagePayloadSource,
} from "./skill-resource-schema";
import { getCacheDir, getDataDir, getUserDataPath } from "./runtime-paths";
import { OS_METADATA_FILE_NAMES } from "./storage-inventory";

const OPERATION_KEY = "skill-library";
const BYTES_PER_MB = 1024 * 1024;
const MAX_PACKAGE_FILES = 4_000;
const MIN_PACKAGE_FILE_BYTES = BYTES_PER_MB;
const IGNORED_ROOTS = new Set([".git", ".package-lifecycle"]);

export const DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES =
  DEFAULT_SKILL_PACKAGE_MAX_FILE_MB * BYTES_PER_MB;

// Module-level so desktop main can apply the user-configured setting globally;
// every canonical publication path funnels through collectPackageFiles.
let maxPackageFileBytes = DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES;

export function setCanonicalSkillMaxPackageFileBytes(bytes: number): void {
  if (!Number.isFinite(bytes) || bytes < MIN_PACKAGE_FILE_BYTES) {
    throw new Error(
      `Canonical Skill max package file bytes must be a finite number >= ${MIN_PACKAGE_FILE_BYTES}, received ${String(bytes)}`,
    );
  }
  maxPackageFileBytes = Math.floor(bytes);
}

export function getCanonicalSkillMaxPackageFileBytes(): number {
  return maxPackageFileBytes;
}

export function resetCanonicalSkillMaxPackageFileBytes(): void {
  maxPackageFileBytes = DEFAULT_MAX_SKILL_PACKAGE_FILE_BYTES;
}

function describePackageFileBytes(bytes: number): string {
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}

function bundlePath(skillId: string): string {
  return path.join(
    getDataDir(),
    "skills",
    encodeCanonicalResourceDirectory(skillId),
  );
}

export function getCanonicalSkillWorkspacePath(skillId: string): string {
  return path.join(
    getCacheDir(),
    "skill-workspaces",
    encodeCanonicalResourceDirectory(skillId),
  );
}

function collectPackageFiles(
  directoryPath: string,
): SkillPackagePayloadSource[] {
  const root = path.resolve(directoryPath);
  if (!fs.existsSync(root)) return [];
  const rootStats = fs.lstatSync(root);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink())
    throw new Error("Canonical Skill package root is unsafe");
  const files: SkillPackagePayloadSource[] = [];
  const pending: Array<{ absolutePath: string; relativePath: string }> = [
    { absolutePath: root, relativePath: "" },
  ];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const entry of fs.readdirSync(current.absolutePath, {
      withFileTypes: true,
    })) {
      if (
        (!current.relativePath && IGNORED_ROOTS.has(entry.name)) ||
        entry.name === ".canonical-bundle-hash" ||
        OS_METADATA_FILE_NAMES.has(entry.name)
      )
        continue;
      const absolutePath = path.join(current.absolutePath, entry.name);
      const relativePath = current.relativePath
        ? `${current.relativePath}/${entry.name}`
        : entry.name;
      if (entry.isSymbolicLink())
        throw new Error("Canonical Skill package contains a symbolic link");
      if (entry.isDirectory()) {
        pending.push({ absolutePath, relativePath });
        continue;
      }
      if (!entry.isFile())
        throw new Error("Canonical Skill package contains an unsafe entry");
      const fileSize = fs.lstatSync(absolutePath).size;
      if (fileSize > maxPackageFileBytes)
        throw new Error(
          `Canonical Skill package file "${relativePath}" (${describePackageFileBytes(fileSize)}) exceeds the single-file size limit (${describePackageFileBytes(maxPackageFileBytes)})`,
        );
      files.push({ path: relativePath, sourcePath: absolutePath });
      if (files.length > MAX_PACKAGE_FILES)
        throw new Error("Canonical Skill package file count limit exceeded");
    }
  }
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

function hashPackageSource(
  files: readonly SkillPackagePayloadSource[],
): Array<{ path: string; size: number; sha256: string }> {
  return files
    .map((file) => {
      const content = fs.readFileSync(file.sourcePath);
      return {
        path: file.path,
        size: content.byteLength,
        sha256: crypto.createHash("sha256").update(content).digest("hex"),
      };
    })
    .sort((left, right) => left.path.localeCompare(right.path));
}

function portableSkillComparisonKey(skill: Skill): string {
  // updated_at is row-level bookkeeping that the DB re-stamps on every write,
  // including no-op updates; on its own it must never force a republish.
  // updated_at 是行级簿记字段，DB 每次 update 都会刷新（包括 no-op 写入），
  // 它自身的变化不得触发重发布。
  const portable = createPortableSkillResource(skill);
  const comparable: Record<string, unknown> = { ...portable };
  delete comparable.updated_at;
  return JSON.stringify(comparable);
}

function isCanonicalSkillPublicationUnchanged(
  current: ReadSkillResourceResult,
  input: {
    skill: Skill;
    versions: readonly SkillVersion[];
    packageFiles: readonly SkillPackagePayloadSource[];
    packageSourcePath: string | undefined;
  },
): boolean {
  if (
    portableSkillComparisonKey(current.skill) !==
    portableSkillComparisonKey(input.skill)
  ) {
    return false;
  }
  const currentVersions = [...current.versions].sort(
    (left, right) => left.version - right.version,
  );
  const nextVersions = [...input.versions].sort(
    (left, right) => left.version - right.version,
  );
  if (JSON.stringify(currentVersions) !== JSON.stringify(nextVersions)) {
    return false;
  }
  if (input.packageSourcePath === undefined) {
    // The package payload is carried over from the current bundle, so the
    // package dimension cannot have changed.
    // 包载荷直接沿用当前 bundle，包维度不可能发生变化。
    return true;
  }
  // Compare against the normalized packageFiles (paths without the "files/"
  // bundle prefix, OS metadata already filtered) — the same shape the
  // collector produces for the next publication.
  // 与归一化的 packageFiles 比较（去掉 "files/" 前缀、已过滤 OS 元数据），
  // 与收集器为下一次发布产出的形状一致。
  const currentPackage = current.packageFiles
    .map((file) => ({ path: file.path, size: file.size, sha256: file.sha256 }))
    .sort((left, right) => left.path.localeCompare(right.path));
  return (
    JSON.stringify(currentPackage) ===
    JSON.stringify(hashPackageSource(input.packageFiles))
  );
}

export function publishCanonicalSkill(input: {
  skill: Skill;
  versions: readonly SkillVersion[];
  packageSourcePath?: string;
  injectPublicationFailure?: (targetPath: string) => void;
}): void {
  recoverCanonicalEntryPublication(getUserDataPath(), OPERATION_KEY);
  const targetPath = bundlePath(input.skill.id);
  const current = fs.existsSync(targetPath)
    ? readSkillResourceBundle(targetPath)
    : null;
  const sourcePath = input.packageSourcePath ?? input.skill.local_repo_path;
  const collectedPackageFiles = sourcePath
    ? collectPackageFiles(sourcePath)
    : [];
  // 缺失或已清空的源目录不得抹掉当前 bundle 仍持有的包载荷：发布是整目录
  // 替换，空清单会把 files/ 永久擦掉（2026-09-06 事故抹掉了 201 个 bundle）。
  // 与 sourcePath === null 分支同一策略：沿用现有载荷。
  const packageFiles =
    collectedPackageFiles.length === 0 &&
    current &&
    current.packageFiles.length > 0
      ? current.packageFiles.map((file) => ({
          path: file.path,
          sourcePath: file.absolutePath,
        }))
      : collectedPackageFiles;
  // Unchanged publications must be skipped: republishing bumps the revision,
  // rewrites the workspace marker, and any consumer that treats those as
  // change signals would loop forever (see the canonical sync republish fix).
  // 内容未变化时必须跳过发布：重发布会推高 revision、重写工作区标记，
  // 任何把二者当变化信号的消费方都会陷入无限循环。
  if (
    current &&
    isCanonicalSkillPublicationUnchanged(current, {
      skill: input.skill,
      versions: input.versions,
      packageFiles,
      packageSourcePath: sourcePath,
    })
  ) {
    return;
  }
  publishCanonicalEntries({
    rootPath: getUserDataPath(),
    operationKey: OPERATION_KEY,
    entries: [
      {
        targetPath,
        prepare(stagePath) {
          materializeSkillResourceBundle({
            bundlePath: stagePath,
            skill: input.skill,
            versions: input.versions,
            packageFiles,
            writePolicy: {
              mode: "create",
              revision: (current?.bundleManifest.revision ?? 0) + 1,
            },
          });
        },
      },
    ],
    injectFailure: input.injectPublicationFailure,
    verify() {
      const restored = readSkillResourceBundle(targetPath);
      if (
        JSON.stringify(createPortableSkillResource(restored.skill)) !==
          JSON.stringify(createPortableSkillResource(input.skill)) ||
        JSON.stringify(restored.versions) !==
          JSON.stringify(
            [...input.versions].sort(
              (left, right) => left.version - right.version,
            ),
          )
      )
        throw new Error("Canonical Skill publication verification failed");
    },
  });
}

export function deleteCanonicalSkill(skillId: string): void {
  recoverCanonicalEntryPublication(getUserDataPath(), OPERATION_KEY);
  const targetPath = bundlePath(skillId);
  if (!fs.existsSync(targetPath)) return;
  publishCanonicalEntries({
    rootPath: getUserDataPath(),
    operationKey: OPERATION_KEY,
    entries: [{ targetPath, delete: true }],
  });
  fs.rmSync(getCanonicalSkillWorkspacePath(skillId), {
    recursive: true,
    force: true,
  });
}

function readWorkspaceBundleHash(workspacePath: string): string | null {
  try {
    const raw = fs.readFileSync(
      path.join(workspacePath, ".canonical-bundle-hash"),
      "utf8",
    );
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function hydrateCanonicalSkillWorkspace(skillId: string): string | null {
  const resourcePath = bundlePath(skillId);
  if (!fs.existsSync(resourcePath)) return null;
  const resource = readSkillResourceBundle(resourcePath);
  if (resource.packageFiles.length === 0) return null;
  const workspacePath = getCanonicalSkillWorkspacePath(skillId);
  if (
    readWorkspaceBundleHash(workspacePath) ===
    resource.bundleManifest.contentHash
  ) {
    return workspacePath;
  }
  const stagePath = `${workspacePath}.stage-${process.pid}`;
  fs.rmSync(stagePath, { recursive: true, force: true });
  fs.mkdirSync(stagePath, { recursive: true, mode: 0o700 });
  try {
    for (const file of resource.packageFiles) {
      const target = path.join(stagePath, ...file.path.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.copyFileSync(file.absolutePath, target, fs.constants.COPYFILE_EXCL);
    }
    fs.writeFileSync(
      path.join(stagePath, ".canonical-bundle-hash"),
      resource.bundleManifest.contentHash,
      { encoding: "utf8", mode: 0o600 },
    );
    fs.rmSync(workspacePath, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(workspacePath), { recursive: true, mode: 0o700 });
    fs.renameSync(stagePath, workspacePath);
    return workspacePath;
  } finally {
    fs.rmSync(stagePath, { recursive: true, force: true });
  }
}
