import fs from "node:fs";
import path from "node:path";

import type {
  SkillLibraryEntry,
  SkillLibraryRoot,
  SkillLibraryRootScanStatus,
  SkillLibraryScanResult,
  SkillLibraryUnparsedEntry,
  SkillLibraryUnrecognizedEntry,
  SkillNameSource,
} from "@agentshub/shared/types";

import { parseSkillMd } from "../skills/skill-frontmatter";

/** A user-registered deep skill inside a collection repository unit. */
export interface SkillLibraryPick {
  rootId: string;
  /** Repository unit path relative to the root. */
  repoPath: string;
  /** Skill directory path relative to the root (starts with repoPath). */
  skillPath: string;
}

const VALID_SKILL_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

const IGNORED_DIRECTORY_NAMES = new Set([
  "node_modules",
  "__pycache__",
  ".venv",
  "venv",
  ".tox",
  ".nox",
  "coverage",
  ".nyc_output",
  ".pnpm-store",
  ".npm",
  "target",
]);

const SKILL_MD_READ_BYTES = 8 * 1024;

function isIgnoredDirectory(name: string): boolean {
  return name.startsWith(".") || IGNORED_DIRECTORY_NAMES.has(name);
}

function readSkillMdHead(skillMdPath: string): {
  text: string;
  size: number;
  mtimeMs: number;
} {
  const stats = fs.statSync(skillMdPath);
  const handle = fs.openSync(skillMdPath, "r");
  try {
    const buffer = Buffer.alloc(Math.min(SKILL_MD_READ_BYTES, stats.size));
    const read = fs.readSync(handle, buffer, 0, buffer.length, 0);
    return {
      text: buffer.toString("utf8", 0, read),
      size: stats.size,
      mtimeMs: stats.mtimeMs,
    };
  } finally {
    fs.closeSync(handle);
  }
}

function readGitMetadata(repoAbsPath: string): {
  hasGitDir: boolean;
  sourceUrl?: string;
  sourceBranch?: string;
} {
  const gitDir = path.join(repoAbsPath, ".git");
  let stats: fs.Stats;
  try {
    stats = fs.statSync(gitDir);
  } catch {
    return { hasGitDir: false };
  }
  if (!stats.isDirectory()) {
    // Worktree-style .git pointers carry no inline config; treat as git
    // checkout without readable origin metadata.
    // worktree 形态的 .git 是文件，不含内联 config；按 git 检出处理但不读元数据。
    return { hasGitDir: true };
  }
  let sourceUrl: string | undefined;
  try {
    const config = fs.readFileSync(path.join(gitDir, "config"), "utf8");
    const originSection = config.match(/\[remote "origin"\]([^[]*)/);
    const url = originSection?.[1]?.match(/url\s*=\s*(\S+)/);
    if (url?.[1]) sourceUrl = url[1];
  } catch {
    // config missing or unreadable: origin metadata stays absent.
  }
  let sourceBranch: string | undefined;
  try {
    const head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    const branch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    if (branch?.[1]) sourceBranch = branch[1];
  } catch {
    // detached HEAD or missing file: branch stays absent.
  }
  return { hasGitDir: true, sourceUrl, sourceBranch };
}

function buildEntry(input: {
  rootId: string;
  libraryPath: string;
  repoPath: string;
  repoName: string;
  skillMdPath: string;
  gitMetadata: {
    hasGitDir: boolean;
    sourceUrl?: string;
    sourceBranch?: string;
  };
  unparsable: SkillLibraryUnparsedEntry[];
}): SkillLibraryEntry | null {
  let head: { text: string; size: number; mtimeMs: number };
  try {
    head = readSkillMdHead(input.skillMdPath);
  } catch (error) {
    input.unparsable.push({
      rootId: input.rootId,
      libraryPath: input.libraryPath,
      reason: `unreadable SKILL.md: ${String(error)}`,
    });
    return null;
  }

  const directoryName = path.posix.basename(input.libraryPath);
  let name = directoryName;
  let nameSource: SkillNameSource = "directory";
  let description = "";
  let version = "";
  let author = "";
  try {
    const parsed = parseSkillMd(head.text);
    if (parsed === null) {
      input.unparsable.push({
        rootId: input.rootId,
        libraryPath: input.libraryPath,
        reason: "frontmatter is missing or unparseable",
      });
      return null;
    }
    const frontmatterName = parsed.frontmatter.name;
    if (
      typeof frontmatterName === "string" &&
      VALID_SKILL_NAME.test(frontmatterName)
    ) {
      name = frontmatterName;
      nameSource = "frontmatter";
    }
    description = parsed.frontmatter.description ?? "";
    version = parsed.frontmatter.version ?? "";
    author = parsed.frontmatter.author ?? "";
  } catch (error) {
    input.unparsable.push({
      rootId: input.rootId,
      libraryPath: input.libraryPath,
      reason: `frontmatter parse failed: ${String(error)}`,
    });
    return null;
  }

  return {
    rootId: input.rootId,
    libraryPath: input.libraryPath,
    repoPath: input.repoPath,
    repoName: input.repoName,
    name,
    nameSource,
    description,
    version,
    author,
    repoKind: input.gitMetadata.hasGitDir ? "git" : "plain",
    sourceUrl: input.gitMetadata.sourceUrl,
    sourceBranch: input.gitMetadata.sourceBranch,
    skillMdBytes: head.size,
    skillMdMtimeMs: head.mtimeMs,
  };
}

interface RepoScanOutcome {
  entries: SkillLibraryEntry[];
  unrecognized: SkillLibraryUnrecognizedEntry[];
  unparsable: SkillLibraryUnparsedEntry[];
}

function scanRepoUnit(
  root: SkillLibraryRoot,
  repoName: string,
  picksByRepoPath: Map<string, SkillLibraryPick[]>,
  outcome: RepoScanOutcome,
): void {
  const repoAbsPath = path.join(root.path, repoName);
  const repoLibraryPath = repoName;
  const gitMetadata = readGitMetadata(repoAbsPath);
  // Depth-2 directories are discovered naturally, so a pick pointing at
  // one is redundant; emitting it twice would collide on the index's
  // unique (root, path) pair. Picks matter only below depth 2.
  // 深度 1–2 目录会被自然发现，指向它们的挑选是冗余的；重复发会撞索引
  // 的 (根, 路径) 唯一约束。挑选只对深度 2 以下有意义。
  const seenLibraryPaths = new Set<string>();

  const rootSkillMd = path.join(repoAbsPath, "SKILL.md");
  if (fs.existsSync(rootSkillMd) && fs.statSync(rootSkillMd).isFile()) {
    const entry = buildEntry({
      rootId: root.id,
      libraryPath: repoLibraryPath,
      repoPath: repoLibraryPath,
      repoName,
      skillMdPath: rootSkillMd,
      gitMetadata,
      unparsable: outcome.unparsable,
    });
    if (entry) {
      seenLibraryPaths.add(repoLibraryPath);
      outcome.entries.push(entry);
    }
  }

  let subEntries: fs.Dirent[];
  try {
    subEntries = fs.readdirSync(repoAbsPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const sub of subEntries) {
    if (!sub.isDirectory() || sub.isSymbolicLink()) continue;
    if (isIgnoredDirectory(sub.name)) continue;
    const subRelative = `${repoLibraryPath}/${sub.name}`;
    const subSkillMd = path.join(repoAbsPath, sub.name, "SKILL.md");
    if (!fs.existsSync(subSkillMd) || !fs.statSync(subSkillMd).isFile()) {
      continue;
    }
    const entry = buildEntry({
      rootId: root.id,
      libraryPath: subRelative,
      repoPath: repoLibraryPath,
      repoName,
      skillMdPath: subSkillMd,
      gitMetadata,
      unparsable: outcome.unparsable,
    });
    if (entry) {
      seenLibraryPaths.add(subRelative);
      outcome.entries.push(entry);
    }
  }

  const repoPicks = picksByRepoPath.get(`${root.id}|${repoName}`);
  if (repoPicks) {
    for (const pick of repoPicks) {
      if (seenLibraryPaths.has(pick.skillPath)) continue;
      const pickAbsPath = path.join(root.path, ...pick.skillPath.split("/"));
      const pickSkillMd = path.join(pickAbsPath, "SKILL.md");
      if (!fs.existsSync(pickSkillMd) || !fs.statSync(pickSkillMd).isFile()) {
        continue;
      }
      const entry = buildEntry({
        rootId: root.id,
        libraryPath: pick.skillPath,
        repoPath: pick.repoPath,
        repoName,
        skillMdPath: pickSkillMd,
        gitMetadata,
        unparsable: outcome.unparsable,
      });
      if (entry) {
        seenLibraryPaths.add(pick.skillPath);
        outcome.entries.push(entry);
      }
    }
  }
}

/**
 * Discover skills under the given library roots. Reads only: the scanned
 * trees are never written. Depth-1 and depth-2 SKILL.md directories are
 * included automatically; deeper directories only when registered in
 * `picks`. Root-level symlinks are reported, never followed.
 */
export function discoverSkillLibrary(
  roots: readonly SkillLibraryRoot[],
  picks: readonly SkillLibraryPick[],
): SkillLibraryScanResult {
  const startedAt = Date.now();
  const picksByRepoPath = new Map<string, SkillLibraryPick[]>();
  for (const pick of picks) {
    const key = `${pick.rootId}|${pick.repoPath}`;
    const bucket = picksByRepoPath.get(key);
    if (bucket) bucket.push(pick);
    else picksByRepoPath.set(key, [pick]);
  }

  const statuses: SkillLibraryRootScanStatus[] = [];
  const entries: SkillLibraryEntry[] = [];
  const unrecognized: SkillLibraryUnrecognizedEntry[] = [];
  const unparsable: SkillLibraryUnparsedEntry[] = [];

  for (const root of roots) {
    let rootStats: fs.Stats;
    try {
      rootStats = fs.statSync(root.path);
    } catch {
      statuses.push({
        rootId: root.id,
        path: root.path,
        status: "unavailable",
        entryCount: 0,
      });
      continue;
    }
    if (!rootStats.isDirectory()) {
      statuses.push({
        rootId: root.id,
        path: root.path,
        status: "unavailable",
        entryCount: 0,
      });
      continue;
    }

    const outcome: RepoScanOutcome = {
      entries: [],
      unrecognized: [],
      unparsable: [],
    };
    let repoDirents: fs.Dirent[];
    try {
      repoDirents = fs.readdirSync(root.path, { withFileTypes: true });
    } catch {
      statuses.push({
        rootId: root.id,
        path: root.path,
        status: "unavailable",
        entryCount: 0,
      });
      continue;
    }
    for (const dirent of repoDirents) {
      if (dirent.isSymbolicLink()) {
        outcome.unrecognized.push({
          rootId: root.id,
          libraryPath: dirent.name,
          reason: "symbolic-link",
        });
        continue;
      }
      if (!dirent.isDirectory()) {
        outcome.unrecognized.push({
          rootId: root.id,
          libraryPath: dirent.name,
          reason: "not-a-directory",
        });
        continue;
      }
      if (isIgnoredDirectory(dirent.name)) continue;
      scanRepoUnit(root, dirent.name, picksByRepoPath, outcome);
    }

    entries.push(...outcome.entries);
    unrecognized.push(...outcome.unrecognized);
    unparsable.push(...outcome.unparsable);
    statuses.push({
      rootId: root.id,
      path: root.path,
      status: "ok",
      entryCount: outcome.entries.length,
    });
  }

  entries.sort((left, right) => {
    if (left.rootId !== right.rootId) return left.rootId.localeCompare(right.rootId);
    return left.libraryPath.localeCompare(right.libraryPath);
  });

  return {
    scannedAt: startedAt,
    durationMs: Date.now() - startedAt,
    roots: statuses,
    entries,
    unrecognized,
    unparsable,
  };
}
