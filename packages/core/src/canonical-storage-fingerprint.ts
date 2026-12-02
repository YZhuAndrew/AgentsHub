import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  CANONICAL_DOMAIN_EMPTY_METADATA_DIRECTORIES,
  CANONICAL_DOMAIN_METADATA_FILES,
  CANONICAL_RESOURCE_DOMAINS,
} from "./canonical-storage-shadow";

/**
 * Stat-only fingerprint over the canonical staging input set. The staged
 * catalog hashes compared by startup reconciliation derive exclusively from
 * these filesystem inputs, so an unchanged digest plus unchanged database
 * catalog hashes proves staging would reproduce the same result without
 * rebuilding a database.
 */
const CANONICAL_STAGING_GRAPH_ROOT_ENTRIES = Object.freeze([
  "assets",
  "catalog.json",
  "folders",
  "output-formats",
  "prompts",
  "relations",
  "tags",
] as const);

const CANONICAL_STAGING_ROOT_ENTRIES: readonly string[] = Object.freeze(
  [
    ...new Set([
      ...CANONICAL_STAGING_GRAPH_ROOT_ENTRIES,
      ...CANONICAL_RESOURCE_DOMAINS,
    ]),
  ].sort(),
);

const OS_METADATA_NAMES: ReadonlySet<string> = new Set([
  ".DS_Store",
  "Thumbs.db",
]);

const CANONICAL_RECONCILE_MARKER_VERSION = 1;
const CANONICAL_RECONCILE_MARKER_KIND =
  "prompthub-catalog-reconcile-fingerprint";

export interface CanonicalStagingFingerprint {
  fingerprint: string;
  entryCount: number;
}

export interface CanonicalReconcileFingerprintMarker {
  kind: typeof CANONICAL_RECONCILE_MARKER_KIND;
  version: typeof CANONICAL_RECONCILE_MARKER_VERSION;
  fsFingerprint: string;
  promptGraphHash: string;
  resourceCatalogHash: string;
  recordedAt: string;
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function isDomainMetadataEntry(
  domain: string,
  relativeDirectory: string,
  name: string,
  isDirectory: boolean,
): boolean {
  if (relativeDirectory !== domain) return false;
  return isDirectory
    ? (CANONICAL_DOMAIN_EMPTY_METADATA_DIRECTORIES[domain] ?? new Set()).has(
        name,
      )
    : (CANONICAL_DOMAIN_METADATA_FILES[domain] ?? new Set()).has(name);
}

function recordEntry(
  hash: crypto.Hash,
  type: string,
  relativePath: string,
  detail: string,
): number {
  hash.update(`${type}|${relativePath}|${detail}\n`);
  return 1;
}

function isIgnoredDirectoryEntry(
  domain: string,
  directory: string,
  name: string,
  isDirectory: boolean,
): boolean {
  if (OS_METADATA_NAMES.has(name)) return true;
  return isDomainMetadataEntry(domain, directory, name, isDirectory);
}

function hasEffectiveEntries(
  directoryPath: string,
  directory: string,
  domain: string,
): boolean {
  return fs
    .readdirSync(directoryPath, { withFileTypes: true })
    .some(
      (entry) =>
        !isIgnoredDirectoryEntry(
          domain,
          directory,
          entry.name,
          entry.isDirectory(),
        ),
    );
}

function walkDirectory(
  hash: crypto.Hash,
  absolutePath: string,
  relativePath: string,
  domain: string,
): number {
  let entryCount = 0;
  const entries = fs
    .readdirSync(absolutePath, { withFileTypes: true })
    .sort((left, right) => compareText(left.name, right.name));
  for (const entry of entries) {
    if (OS_METADATA_NAMES.has(entry.name)) continue;
    const childRelativePath = `${relativePath}/${entry.name}`;
    const childAbsolutePath = path.join(absolutePath, entry.name);
    const stats = fs.lstatSync(childAbsolutePath);
    if (
      isDomainMetadataEntry(
        domain,
        relativePath,
        entry.name,
        stats.isDirectory(),
      )
    ) {
      continue;
    }
    if (stats.isSymbolicLink()) {
      entryCount += recordEntry(
        hash,
        "symlink",
        childRelativePath,
        fs.readlinkSync(childAbsolutePath),
      );
    } else if (stats.isDirectory()) {
      // Empty subtrees stage identically to absent ones (staging reads
      // files only), so they must not perturb the digest.
      if (!hasEffectiveEntries(childAbsolutePath, childRelativePath, domain)) {
        continue;
      }
      entryCount += recordEntry(hash, "dir", childRelativePath, "");
      entryCount += walkDirectory(
        hash,
        childAbsolutePath,
        childRelativePath,
        domain,
      );
    } else if (stats.isFile()) {
      entryCount += recordEntry(
        hash,
        "file",
        childRelativePath,
        `${stats.size}|${Math.floor(stats.mtimeMs)}`,
      );
    } else {
      throw new Error(
        `canonical staging entry is not a regular file: ${childRelativePath}`,
      );
    }
  }
  return entryCount;
}

export function computeCanonicalStagingFingerprint(
  dataPath: string,
  options: { skillLibraryActive?: boolean } = {},
): CanonicalStagingFingerprint {
  const rootStats = fs.lstatSync(dataPath);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) {
    throw new Error(
      "canonical staging fingerprint root must be a regular directory",
    );
  }
  const hash = crypto.createHash("sha256");
  let entryCount = 0;
  for (const name of CANONICAL_STAGING_ROOT_ENTRIES) {
    // The external skill library owns the skills domain once active: its
    // directory churn must not destabilize the staging fingerprint.
    // 外部技能库接管后，skills 目录的变化不得影响暂存指纹。
    if (options.skillLibraryActive === true && name === "skills") continue;
    const entryPath = path.join(dataPath, name);
    let stats: fs.Stats;
    try {
      stats = fs.lstatSync(entryPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        hash.update(`absent|${name}|\n`);
        continue;
      }
      throw error;
    }
    if (stats.isSymbolicLink()) {
      entryCount += recordEntry(
        hash,
        "symlink",
        name,
        fs.readlinkSync(entryPath),
      );
    } else if (
      stats.isFile() &&
      CANONICAL_STAGING_GRAPH_ROOT_ENTRIES.includes(
        name as (typeof CANONICAL_STAGING_GRAPH_ROOT_ENTRIES)[number],
      )
    ) {
      entryCount += recordEntry(
        hash,
        "file",
        name,
        `${stats.size}|${Math.floor(stats.mtimeMs)}`,
      );
    } else if (stats.isDirectory()) {
      if (!hasEffectiveEntries(entryPath, name, name)) {
        hash.update(`absent|${name}|\n`);
        continue;
      }
      entryCount += recordEntry(hash, "dir", name, "");
      entryCount += walkDirectory(hash, entryPath, name, name);
    } else {
      throw new Error(`canonical staging root entry is invalid: ${name}`);
    }
  }
  return { fingerprint: hash.digest("hex"), entryCount };
}

export function canonicalReconcileMarkerPath(rootPath: string): string {
  return path.join(rootPath, "cache", "catalog-reconcile-fingerprint.json");
}

function isHexHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
}

export function readCanonicalReconcileMarker(
  rootPath: string,
): CanonicalReconcileFingerprintMarker | null {
  let raw: string;
  try {
    raw = fs.readFileSync(canonicalReconcileMarkerPath(rootPath), "utf8");
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      parsed.kind !== CANONICAL_RECONCILE_MARKER_KIND ||
      parsed.version !== CANONICAL_RECONCILE_MARKER_VERSION ||
      !isHexHash(parsed.fsFingerprint) ||
      !isHexHash(parsed.promptGraphHash) ||
      !isHexHash(parsed.resourceCatalogHash)
    ) {
      return null;
    }
    return {
      kind: CANONICAL_RECONCILE_MARKER_KIND,
      version: CANONICAL_RECONCILE_MARKER_VERSION,
      fsFingerprint: parsed.fsFingerprint,
      promptGraphHash: parsed.promptGraphHash,
      resourceCatalogHash: parsed.resourceCatalogHash,
      recordedAt:
        typeof parsed.recordedAt === "string"
          ? parsed.recordedAt
          : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeCanonicalReconcileMarker(
  rootPath: string,
  data: {
    fsFingerprint: string;
    promptGraphHash: string;
    resourceCatalogHash: string;
  },
): void {
  const markerPath = canonicalReconcileMarkerPath(rootPath);
  const marker: CanonicalReconcileFingerprintMarker = {
    kind: CANONICAL_RECONCILE_MARKER_KIND,
    version: CANONICAL_RECONCILE_MARKER_VERSION,
    fsFingerprint: data.fsFingerprint,
    promptGraphHash: data.promptGraphHash,
    resourceCatalogHash: data.resourceCatalogHash,
    recordedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  const temporaryPath = path.join(
    path.dirname(markerPath),
    `.${path.basename(markerPath)}.${crypto.randomUUID()}.tmp`,
  );
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(marker, null, 2));
    fs.renameSync(temporaryPath, markerPath);
  } catch (error) {
    try {
      fs.rmSync(temporaryPath, { force: true });
    } catch {
      // Best-effort cleanup of the temporary marker; the write failure
      // itself is reported to the caller.
    }
    throw error;
  }
}
