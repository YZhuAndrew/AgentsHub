import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import type { Database, SkillLibraryDB } from "@agentshub/db";

import {
  cloneRepo,
  gitAvailable as probeGitAvailable,
  runGit,
  GitExecutionError,
} from "./skill-git-executor";
import {
  discoverSkillLibrary,
  type SkillLibraryPick,
} from "./skill-library-discovery";
import { reconcileSkillLibraryIndex } from "./skill-library-reconcile";
import { readSkillLibraryRootsFromDb } from "./skill-library-root";

export type LibraryInstallStatus =
  | "cloned"
  | "reused"
  | "plain"
  | "created"
  | "created-plain"
  | "clone-failed"
  | "target-conflict";

export interface LibraryGitDeps {
  db: Database.Database;
  libraryDb: SkillLibraryDB;
}

export interface LibraryInstallInput {
  rootId?: string;
  sourceUrl?: string;
  deepPick?: string;
  newSkill?: { name: string; content: string };
  /** Availability override; defaults to a real probe. */
  gitAvailable?: boolean;
  /** Non-git payload source (zip/store/local dir) for plain-directory mode. */
  copySource?: {
    fromDir: string;
    copy?: (from: string, to: string) => void;
  };
  env?: Record<string, string>;
  depth?: number | null;
  branch?: string;
  onProgress?: (phase: string, message: string) => void;
}

export interface LibraryInstallResult {
  status: LibraryInstallStatus;
  rootId: string;
  repoName: string;
  repoPath: string;
  libraryPaths: string[];
  branch?: string;
}

function sanitizeRepoName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "");
  return cleaned || "skill-repo";
}

function repoNameFromUrl(url: string): string {
  const withoutFragment = url.split("#")[0] ?? url;
  const base = path.basename(withoutFragment.replace(/\/+$/, ""));
  return sanitizeRepoName(base.replace(/\.git$/i, ""));
}

function readOriginUrl(repoDir: string): string | null {
  try {
    const config = fs.readFileSync(
      path.join(repoDir, ".git", "config"),
      "utf8",
    );
    const originSection = config.match(/\[remote "origin"\]([^[]*)/);
    return originSection?.[1]?.match(/url\s*=\s*(\S+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function randomSuffix(): string {
  return crypto.randomBytes(4).toString("hex");
}

function refreshIndex(
  db: Database.Database,
  libraryDb: SkillLibraryDB,
  roots: ReturnType<typeof readSkillLibraryRootsFromDb>,
  picks: readonly SkillLibraryPick[],
): {
  reconcile: ReturnType<typeof reconcileSkillLibraryIndex>;
  entries: ReturnType<typeof discoverSkillLibrary>["entries"];
} {
  const scan = discoverSkillLibrary(roots, picks);
  return {
    reconcile: reconcileSkillLibraryIndex(libraryDb, scan),
    entries: scan.entries,
  };
}

/**
 * Install = clone into the skill library, preserving .git. Existing clones
 * of the same origin are reused; same-name directories with a different
 * origin are refused untouched. Non-git payloads and git-less machines fall
 * back to a plain directory. The index is refreshed from disk afterwards,
 * so the directory remains the only content authority.
 * 安装即克隆进技能库并保留 .git。同源已有克隆直接复用；同名异源目录原样
 * 拒绝。非 git 载荷与无 git 环境回退普通目录。落盘后从磁盘刷新索引——
 * 目录始终是唯一的内容权威。
 */
export async function installToSkillLibrary(
  deps: LibraryGitDeps,
  input: LibraryInstallInput,
): Promise<LibraryInstallResult> {
  const { db, libraryDb } = deps;
  const roots = readSkillLibraryRootsFromDb(db);
  const root =
    roots.find((candidate) => candidate.id === input.rootId) ?? roots[0];
  if (!root) {
    throw new Error("No skill library root is configured");
  }

  const onProgress = (phase: string, message: string): void => {
    input.onProgress?.(phase, message);
  };

  // ── Create-from-scratch ────────────────────────────────────────────────
  if (input.newSkill) {
    const name = sanitizeRepoName(input.newSkill.name);
    const target = path.join(root.path, name);
    if (fs.existsSync(target)) {
      return {
        status: "target-conflict",
        rootId: root.id,
        repoName: name,
        repoPath: name,
        libraryPaths: [],
      };
    }
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(
      path.join(target, "SKILL.md"),
      input.newSkill.content,
      "utf8",
    );
    let status: LibraryInstallStatus = "created-plain";
    const hasGit = input.gitAvailable ?? probeGitAvailable();
    if (hasGit) {
      try {
        await runGit(["init", "-b", "main"], {
          cwd: target,
          env: input.env,
        });
        status = "created";
      } catch (error) {
        onProgress(
          "writing",
          `git init unavailable (${String(error)}); keeping plain directory`,
        );
      }
    }
    refreshIndex(db, libraryDb, roots, []);
    onProgress("indexing", "index refreshed");
    return {
      status,
      rootId: root.id,
      repoName: name,
      repoPath: name,
      libraryPaths: [name],
      branch: status === "created" ? "main" : undefined,
    };
  }

  if (!input.sourceUrl) {
    throw new Error("installToSkillLibrary requires sourceUrl or newSkill");
  }
  const repoName = repoNameFromUrl(input.sourceUrl);
  const target = path.join(root.path, repoName);

  // ── Reuse or conflict ──────────────────────────────────────────────────
  if (fs.existsSync(target)) {
    const existingOrigin = readOriginUrl(target);
    const sameOrigin =
      existingOrigin !== null &&
      (existingOrigin === input.sourceUrl ||
        existingOrigin.replace(/\.git$/i, "") ===
          input.sourceUrl.replace(/\.git$/i, ""));
    if (sameOrigin) {
      const picks: SkillLibraryPick[] = libraryDb.listLibraryPicks(root.id).map(
        (row) => ({
          rootId: row.root_id,
          repoPath: row.repo_path,
          skillPath: row.skill_path,
        }),
      );
      const { entries } = refreshIndex(db, libraryDb, roots, picks);
      return {
        status: "reused",
        rootId: root.id,
        repoName,
        repoPath: repoName,
        libraryPaths: entries
          .filter(
            (entry) =>
              entry.rootId === root.id &&
              (entry.libraryPath === repoName ||
                entry.libraryPath.startsWith(`${repoName}/`)),
          )
          .map((entry) => entry.libraryPath),
      };
    }
    return {
      status: "target-conflict",
      rootId: root.id,
      repoName,
      repoPath: repoName,
      libraryPaths: [],
    };
  }

  const hasGit = input.gitAvailable ?? probeGitAvailable();

  // ── Plain-directory mode (no git, or a non-git payload) ────────────────
  if (!hasGit || input.copySource) {
    const source = input.copySource?.fromDir;
    if (!source || !fs.existsSync(path.join(source, "SKILL.md"))) {
      return {
        status: "clone-failed",
        rootId: root.id,
        repoName,
        repoPath: repoName,
        libraryPaths: [],
      };
    }
    onProgress("writing", `copying into ${repoName}`);
    const staging = path.join(root.path, `.${repoName}.copy-${randomSuffix()}`);
    const copy =
      input.copySource?.copy ??
      ((from: string, to: string) => {
        fs.cpSync(from, to, { recursive: true });
      });
    copy(source, staging);
    fs.renameSync(staging, target);
    const { entries } = refreshIndex(db, libraryDb, roots, []);
    return {
      status: "plain",
      rootId: root.id,
      repoName,
      repoPath: repoName,
      libraryPaths: entries
        .filter((entry) => entry.rootId === root.id)
        .map((entry) => entry.libraryPath),
    };
  }

  // ── Clone ──────────────────────────────────────────────────────────────
  const staging = path.join(root.path, `.${repoName}.clone-${randomSuffix()}`);
  onProgress("cloning", `cloning ${repoName}`);
  let branch = "main";
  try {
    const cloned = await cloneRepo({
      url: input.sourceUrl,
      targetPath: staging,
      depth: input.depth ?? 1,
      branch: input.branch,
      env: input.env,
    });
    branch = cloned.branch;
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    if (error instanceof GitExecutionError && error.code === "command-failed") {
      // A depth-1 clone can fail on old servers; retry with full history.
      try {
        const retry = await cloneRepo({
          url: input.sourceUrl,
          targetPath: staging,
          depth: null,
          branch: input.branch,
          env: input.env,
        });
        branch = retry.branch;
      } catch {
        fs.rmSync(staging, { recursive: true, force: true });
        return {
          status: "clone-failed",
          rootId: root.id,
          repoName,
          repoPath: repoName,
          libraryPaths: [],
        };
      }
    } else {
      return {
        status: "clone-failed",
        rootId: root.id,
        repoName,
        repoPath: repoName,
        libraryPaths: [],
      };
    }
  }
  fs.renameSync(staging, target);

  // ── Deep picks + index refresh ─────────────────────────────────────────
  const picks: SkillLibraryPick[] = libraryDb.listLibraryPicks(root.id).map(
    (row) => ({
      rootId: row.root_id,
      repoPath: row.repo_path,
      skillPath: row.skill_path,
    }),
  );
  if (input.deepPick) {
    // deepPick is repo-relative (what the installer's monorepo picker
    // knows); the library path prepends the repo name.
    // deepPick 是仓库内相对路径（安装器的 monorepo 选择器所知）；库内路径
    // 在前面拼上仓库名。
    const libraryPath = `${repoName}/${input.deepPick.replace(/^\/+/, "")}`;
    libraryDb.insertLibraryPick(root.id, repoName, libraryPath);
    picks.push({
      rootId: root.id,
      repoPath: repoName,
      skillPath: libraryPath,
    });
  }

  onProgress("indexing", "index refreshed");
  const { entries } = refreshIndex(db, libraryDb, roots, picks);
  return {
    status: "cloned",
    rootId: root.id,
    repoName,
    repoPath: repoName,
    libraryPaths: entries
      .filter(
        (entry) =>
          entry.rootId === root.id &&
          (entry.libraryPath === repoName ||
            entry.libraryPath.startsWith(`${repoName}/`)),
      )
      .map((entry) => entry.libraryPath),
    branch,
  };
}
