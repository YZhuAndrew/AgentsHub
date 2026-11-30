/**
 * One-time repair for the 2026-09-06 canonical Skill package wipe
 * (spec/changes/active/canonical-skill-package-wipe-defense/).
 *
 * Restores `files/` package payloads for canonical Skill bundles whose
 * package tree was erased by the silent-empty-package publication bug:
 *
 *   1. Copy the intact `files/` tree from an upgrade safety point into a
 *      temporary directory (never into the bundle itself — `readResourceBundle`
 *      rejects undeclared entries, so the bundle must be materialized fresh).
 *   2. Republish the bundle through the journaled publication API with the
 *      restored payloads, so the manifest regains its `files/` entries.
 *   3. Hydrate the writable cache workspace from the repaired bundle.
 *
 * Bundles missing from the safety point fall back to the latest version's
 * `filesSnapshot` (text content only; binary entries are placeholders and are
 * skipped), which unblocks the remote update flow as a recovery path.
 *
 * Usage:
 *   node scripts/repair-canonical-skill-packages.mts --dry-run
 *   node scripts/repair-canonical-skill-packages.mts \
 *     [--safety-point <path to upgrade safety point root>]
 *
 * The desktop app must be fully quit while this runs.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { publishCanonicalEntries } from "../packages/core/src/canonical-entry-publication";
import {
  getCanonicalSkillWorkspacePath,
  hydrateCanonicalSkillWorkspace,
} from "../packages/core/src/canonical-skill-library";
import {
  materializeSkillResourceBundle,
  readSkillResourceBundle,
} from "../packages/core/src/skill-resource-schema";
import { getUserDataPath } from "../packages/core/src/runtime-paths";

interface PackagePayloadSource {
  path: string;
  sourcePath: string;
}

interface RepairReport {
  id: string;
  name: string;
  status: "repaired" | "snapshot-fallback" | "healthy" | "unrecoverable" | "failed";
  detail: string;
}

const SKILL_LIBRARY_OPERATION_KEY = "skill-library";
const DEFAULT_SAFETY_POINT = path.join(
  getUserDataPath(),
  "backups",
  "safety-points",
  "upgrades",
  "v0.8.4-2026-09-02T11-50-34-476Z",
);
const SNAPSHOT_PLACEHOLDER = "[binary file]";

function parseSafetyPointArg(): string {
  const index = process.argv.indexOf("--safety-point");
  if (index >= 0 && process.argv[index + 1]) {
    return path.resolve(process.argv[index + 1]);
  }
  return DEFAULT_SAFETY_POINT;
}

function assertAppQuit(): void {
  try {
    execFileSync("pgrep", ["-x", "AgentsHub"], { stdio: "pipe" });
  } catch {
    return; // pgrep found no process: the app is quit.
  }
  throw new Error("AgentsHub is running; quit it before repairing.");
}

function collectPackageSources(rootDir: string): PackagePayloadSource[] {
  const files: PackagePayloadSource[] = [];
  const walk = (directory: string, relative: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === ".DS_Store" || entry.name === ".git") continue;
      const absolutePath = path.join(directory, entry.name);
      const childPath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(absolutePath, childPath);
      else if (entry.isFile()) {
        files.push({ path: childPath, sourcePath: absolutePath });
      }
    }
  };
  walk(rootDir, "");
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

/** Rebuild payloads from the newest version snapshot (text entries only). */
function collectSnapshotSources(bundlePath: string): {
  tempRoot: string;
  files: PackagePayloadSource[];
} {
  const bundle = readSkillResourceBundle(bundlePath);
  const newest = [...bundle.versions].sort(
    (left, right) => right.version - left.version,
  )[0];
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-snapshot-"));
  const files: PackagePayloadSource[] = [];
  if (newest?.filesSnapshot) {
    for (const entry of newest.filesSnapshot) {
      if (!entry.content || entry.content === SNAPSHOT_PLACEHOLDER) continue;
      if (!entry.content.trim()) continue;
      const target = path.join(tempRoot, ...entry.relativePath.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.content, "utf8");
      files.push({ path: entry.relativePath, sourcePath: target });
    }
  }
  return {
    tempRoot,
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
  };
}

function republishBundle(
  activeRoot: string,
  bundlePath: string,
  revision: number,
  packageFiles: PackagePayloadSource[],
): void {
  const current = readSkillResourceBundle(bundlePath);
  publishCanonicalEntries({
    rootPath: activeRoot,
    operationKey: SKILL_LIBRARY_OPERATION_KEY,
    entries: [
      {
        targetPath: bundlePath,
        prepare(stagePath: string): void {
          materializeSkillResourceBundle({
            bundlePath: stagePath,
            skill: current.skill,
            versions: current.versions,
            packageFiles,
            writePolicy: { mode: "create", revision },
          });
        },
      },
    ],
  });
}

function repairBundle(
  activeRoot: string,
  bundlesDir: string,
  backupSkillsDir: string,
  skillId: string,
): RepairReport {
  const bundlePath = path.join(bundlesDir, skillId);
  const name = readSkillResourceBundle(bundlePath).skill.name;
  const backupFiles = path.join(backupSkillsDir, skillId, "files");
  const hasBackup = fs.existsSync(backupFiles);

  let packageFiles: PackagePayloadSource[];
  let status: RepairReport["status"];
  let tempRoots: string[] = [];
  if (hasBackup) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-repair-"));
    tempRoots.push(tempRoot);
    const tempFiles = path.join(tempRoot, "files");
    fs.cpSync(backupFiles, tempFiles, {
      recursive: true,
      filter: (source: string) => path.basename(source) !== ".DS_Store",
    });
    packageFiles = collectPackageSources(tempFiles);
    status = "repaired";
  } else {
    const snapshot = collectSnapshotSources(bundlePath);
    tempRoots.push(snapshot.tempRoot);
    packageFiles = snapshot.files;
    status = "snapshot-fallback";
  }
  try {
    if (packageFiles.length === 0) {
      return { id: skillId, name, status: "unrecoverable", detail: "no usable package source" };
    }
    if (!hasBackup && !packageFiles.some((file) => file.path === "SKILL.md")) {
      return {
        id: skillId,
        name,
        status: "unrecoverable",
        detail: "snapshot fallback lacks a root SKILL.md",
      };
    }

    const baselineRevision = readSkillResourceBundle(bundlePath).bundleManifest.revision;
    republishBundle(activeRoot, bundlePath, baselineRevision + 1, packageFiles);
  } finally {
    for (const tempRoot of tempRoots) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }

  const repaired = readSkillResourceBundle(bundlePath);
  if (repaired.packageFiles.length === 0) {
    throw new Error("package payloads still empty after republication");
  }
  if (!hydrateCanonicalSkillWorkspace(skillId)) {
    throw new Error("workspace hydration returned null after republication");
  }
  const workspacePath = getCanonicalSkillWorkspacePath(skillId);
  if (!fs.existsSync(path.join(workspacePath, "SKILL.md"))) {
    throw new Error("hydrated workspace lacks SKILL.md");
  }
  return {
    id: skillId,
    name,
    status,
    detail: `${repaired.packageFiles.length} files restored`,
  };
}

function main(): number {
  const dryRun = process.argv.includes("--dry-run");
  const safetyPoint = parseSafetyPointArg();
  const activeRoot = getUserDataPath();
  const bundlesDir = path.join(activeRoot, "data", "skills");
  const backupSkillsDir = path.join(safetyPoint, "data", "skills");
  for (const dir of [bundlesDir, backupSkillsDir]) {
    if (!fs.existsSync(dir)) {
      console.error(`Required directory is missing: ${dir}`);
      return 1;
    }
  }
  if (!dryRun) assertAppQuit();

  const candidates: string[] = [];
  let healthy = 0;
  for (const entry of fs.readdirSync(bundlesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    if (fs.existsSync(path.join(bundlesDir, entry.name, "files"))) healthy += 1;
    else candidates.push(entry.name);
  }
  console.log(
    `bundles: ${healthy + candidates.length}, healthy: ${healthy}, wiped: ${candidates.length}`,
  );
  if (dryRun) {
    for (const id of candidates) {
      const mode = fs.existsSync(path.join(backupSkillsDir, id, "files"))
        ? "safety-point"
        : "version-snapshot";
      console.log(`  would repair ${id} from ${mode}`);
    }
    return 0;
  }

  const reports: RepairReport[] = [];
  for (const id of candidates) {
    try {
      reports.push(repairBundle(activeRoot, bundlesDir, backupSkillsDir, id));
    } catch (error) {
      reports.push({
        id,
        name: "?",
        status: "failed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const counts = new Map<string, number>();
  for (const report of reports) {
    counts.set(report.status, (counts.get(report.status) ?? 0) + 1);
    if (report.status !== "repaired" && report.status !== "snapshot-fallback") {
      console.log(`  ${report.status}: ${report.name} (${report.id}) — ${report.detail}`);
    }
  }
  console.log(
    JSON.stringify(
      {
        repaired: counts.get("repaired") ?? 0,
        snapshotFallback: counts.get("snapshot-fallback") ?? 0,
        unrecoverable: counts.get("unrecoverable") ?? 0,
        failed: counts.get("failed") ?? 0,
        alreadyHealthy: healthy,
      },
      null,
      2,
    ),
  );
  return counts.get("failed") ? 1 : 0;
}

process.exit(main());
