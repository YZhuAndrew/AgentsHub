import * as fs from "fs/promises";

import { computeSkillPackageFingerprintV1Sync } from "@agentshub/shared/utils/skill-source-update";
import type { SkillPlatformInstallOverwriteOptions } from "@agentshub/shared/types";

import { getErrorCode } from "./skill-installer-internal";
import { readLocalRepoFileBuffersByPath } from "./skill-installer-repo";

/**
 * Classification of an existing platform deployment target before an install
 * overwrites it. Copy-mode targets are independent directories, so a target
 * the user edited outside of AgentsHub must not be removed silently.
 */
export type DeployTargetState =
  | "absent"
  | "ours-symlink"
  | "unmodified-copy"
  | "modified-copy";

/**
 * The slice of the per-platform activation record the guard consults.
 * `deployedFingerprint` is the canonical fingerprint recorded by the last
 * AgentsHub deploy; a target still matching it was not touched since.
 */
export interface DeployTargetRecord {
  deployedFingerprint?: string;
}

export interface DeployTargetInspection {
  targetPath: string;
  state: DeployTargetState;
  targetFingerprint?: string;
  canonicalFingerprint?: string;
}

export interface InspectDeployTargetInput {
  targetDir: string;
  canonicalDir: string;
  record?: DeployTargetRecord | undefined;
}

/**
 * Directory fingerprint using the same primitives (and therefore the same
 * values) as `computeRepoDirectoryFingerprint`, without importing the
 * SkillInstaller facade that `skill-repo-sync.ts` transitively depends on.
 */
export async function computeDeployDirectoryFingerprint(
  directoryPath: string,
): Promise<string> {
  const entries = await readLocalRepoFileBuffersByPath(directoryPath);
  return computeSkillPackageFingerprintV1Sync(entries).fingerprint;
}

/**
 * Classify an existing deployment target before an install removes it.
 * Fail-safe by design: any inspection error degrades to `modified-copy` so
 * the caller asks the user instead of deleting data it could not read.
 */
export async function inspectDeployTarget(
  input: InspectDeployTargetInput,
): Promise<DeployTargetInspection> {
  const { targetDir, canonicalDir, record } = input;
  const modified: DeployTargetInspection = {
    targetPath: targetDir,
    state: "modified-copy",
  };

  let stat: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    stat = await fs.lstat(targetDir);
  } catch (error: unknown) {
    if (getErrorCode(error) === "ENOENT") {
      return { ...modified, state: "absent" };
    }
    return modified;
  }

  if (stat.isSymbolicLink()) {
    // A dead link carries nothing user-owned: after canonical-cache cleanups
    // these are our own stale links, so treat them as absent rather than
    // prompting on every redeploy.
    try {
      const [realTarget, realCanonical] = await Promise.all([
        fs.realpath(targetDir),
        fs.realpath(canonicalDir),
      ]);
      if (realTarget === realCanonical) {
        return { ...modified, state: "ours-symlink" };
      }
    } catch {
      return { ...modified, state: "absent" };
    }
    return modified;
  }

  if (!stat.isDirectory()) {
    return modified;
  }

  try {
    const [targetFingerprint, canonicalFingerprint] = await Promise.all([
      computeDeployDirectoryFingerprint(targetDir),
      computeDeployDirectoryFingerprint(canonicalDir),
    ]);
    if (
      targetFingerprint === canonicalFingerprint ||
      (record?.deployedFingerprint !== undefined &&
        record.deployedFingerprint === targetFingerprint)
    ) {
      return {
        targetPath: targetDir,
        state: "unmodified-copy",
        targetFingerprint,
        canonicalFingerprint,
      };
    }
    return {
      targetPath: targetDir,
      state: "modified-copy",
      targetFingerprint,
      canonicalFingerprint,
    };
  } catch {
    return modified;
  }
}

/**
 * Validate the renderer-supplied install options payload for the deploy
 * channels. IPC inputs are untrusted: anything but an optional object with an
 * optional boolean `overwriteDirtyTarget` is rejected.
 */
export function parseInstallOverwriteOptions(
  value: unknown,
): SkillPlatformInstallOverwriteOptions {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("install options must be an object when provided");
  }
  // Narrowed to a non-null object above; field access still treats every
  // value as unknown until validated.
  const flag: unknown = (value as { overwriteDirtyTarget?: unknown })
    .overwriteDirtyTarget;
  if (flag === undefined) {
    return {};
  }
  if (typeof flag !== "boolean") {
    throw new Error("overwriteDirtyTarget must be a boolean when provided");
  }
  return { overwriteDirtyTarget: flag };
}
