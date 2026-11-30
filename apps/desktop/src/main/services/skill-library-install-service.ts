import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  installToSkillLibrary,
  isSkillLibraryActive,
} from "@agentshub/core";
import { SkillLibraryDB } from "@agentshub/db";
import type { Database } from "@agentshub/db";
import type {
  Skill,
  SkillPackageOperationRequest,
  SkillPackageOperationResult,
} from "@agentshub/shared/types";
import type { SkillPackageOperationEmit } from "./skill-package-lifecycle";

import { buildGitSpawnEnv } from "./network-proxy";
import { createGithubCloneAuth } from "./skill-installer-utils";
import { extractSkillZipArchive } from "./skill-archive-extractor";
import { cloneGitRepoWithCodeloadFallback } from "./skill-git-codeload";
import { scheduleSafetyScan } from "./skill-distribute-guard";

type Emit = SkillPackageOperationEmit | undefined;

function failure(
  request: SkillPackageOperationRequest,
  code: import("@agentshub/shared/types").SkillPackageOperationFailureCode,
  phase: import("@agentshub/shared/types").SkillPackageOperationPhase,
  summary: string,
): SkillPackageOperationResult {
  return {
    status: "failed",
    operation: request.operation,
    failure: { code, phase, summary },
  };
}

async function buildCloneEnv(url: string): Promise<{
  env: Record<string, string>;
  cleanup: () => Promise<void>;
}> {
  const [proxyEnv, auth] = await Promise.all([
    buildGitSpawnEnv(url),
    createGithubCloneAuth(url),
  ]);
  const env: Record<string, string> = { ...proxyEnv };
  if (auth) Object.assign(env, auth.env);
  return {
    env,
    cleanup: async () => {
      await auth?.cleanup();
    },
  };
}

function libraryRowIds(
  db: Database.Database,
  rootId: string,
  libraryPaths: readonly string[],
): string[] {
  const statement = db.prepare(
    "SELECT id FROM skills WHERE library_root_id = ? AND library_path = ?",
  );
  const ids: string[] = [];
  for (const libraryPath of libraryPaths) {
    const row = statement.get(rootId, libraryPath) as { id: string } | undefined;
    if (row) ids.push(row.id);
  }
  return ids;
}

function skillById(db: Database.Database, skillId: string): Skill | null {
  const row = db.prepare("SELECT * FROM skills WHERE id = ?").get(skillId);
  if (!row) return null;
  // Full row (all persisted columns) is the persisted entity projection.
  // 整行（全部持久化列）即持久化实体投影。
  return { ...(row as Record<string, unknown>) } as unknown as Skill;
}

function isGithubHttps(url: string): boolean {
  return /^https:\/\/github\.com\//i.test(url);
}

function parseGithubUrl(url: string): {
  host: string;
  owner: string;
  repo: string;
} {
  const parsed = new URL(url);
  const [owner, repoWithSuffix] = parsed.pathname
    .replace(/^\//, "")
    .split("/");
  return {
    host: parsed.host,
    owner: owner ?? "",
    repo: (repoWithSuffix ?? "").replace(/\.git$/i, ""),
  };
}

function toOperationResult(
  rawDb: Database.Database,
  request: SkillPackageOperationRequest,
  result: {
    status: string;
    rootId: string;
    repoName: string;
    libraryPaths: readonly string[];
  },
): SkillPackageOperationResult {
  if (result.status === "clone-failed" || result.status === "target-conflict") {
    return failure(
      request,
      result.status === "clone-failed" ? "SOURCE_UNAVAILABLE" : "CONFLICT",
      "resolving",
      `Skill library install failed (${result.status}) for ${result.repoName}`,
    );
  }
  // Background safety scan for each installed path; the verdict stays
  // advisory until distribution (the install-time gate re-checks).
  // 每个安装路径的后台安全扫描；分发前结论只是建议（安装时门禁复检）。
  const libraryDb = new SkillLibraryDB(rawDb);
  const ids = libraryRowIds(rawDb, result.rootId, result.libraryPaths);
  for (const skillId of ids) {
    const row = libraryDb.getLibraryRowById(skillId);
    const skill = skillById(rawDb, skillId);
    if (!row || !skill) continue;
    scheduleSafetyScan(rawDb, skillId, row.local_repo_path, skill.content ?? "");
  }
  const primaryId = ids[0];
  const skill = primaryId ? skillById(rawDb, primaryId) : null;
  if (!skill) {
    return failure(
      request,
      "INVALID_PACKAGE",
      "finalizing",
      "Installed skill row was not found after index refresh",
    );
  }
  return {
    status: "completed",
    operation: request.operation,
    skill,
  };
}

/**
 * Library-mode install: clone (or copy) straight into the configured skill
 * library and refresh the index from disk. Replaces the staging/lifecycle
 * path while the library is the active authority. git clone failures on
 * github.com fall back to the codeload tarball as a plain directory.
 * 库模式安装：直接克隆（或复制）进已配置的技能库并从磁盘刷新索引。库为
 * 当前权威时替代暂存/生命周期路径。github 克隆失败回退 codeload tarball
 * 以普通目录进库。
 */
export async function runLibraryInstall(
  rawDb: Database.Database,
  request: SkillPackageOperationRequest,
  emit?: Emit,
): Promise<SkillPackageOperationResult> {
  // Map the core library stages onto the existing progress vocabulary so
  // the renderer's token→i18n table keeps working unchanged.
  // 把库安装阶段映射到既有进度词表，渲染层的 token→i18n 表无需改动。
  const emitProgress = (phase: string, message: string): void => {
    const tokenMap: Record<string, { phase: SkillPackageOperationResult extends never ? never : "resolving" | "staging" | "scanning" | "applying" | "finalizing"; message: string }> = {
      cloning: { phase: "resolving", message: "cloning-repository" },
      writing: { phase: "staging", message: "writing-install" },
      indexing: { phase: "scanning", message: "reading-files-fingerprint" },
      resolving: { phase: "resolving", message: "cloning-repository" },
    };
    const mapped = tokenMap[phase] ?? {
      phase: "resolving" as const,
      message,
    };
    emit?.(mapped);
  };
  const libraryDb = new SkillLibraryDB(rawDb);
  const source = request.source;
  const directory = "directory" in source ? source.directory : undefined;

  if (source.kind === "remote-git") {
    emitProgress("resolving", source.repoUrl);
    const { env, cleanup } = await buildCloneEnv(source.repoUrl);
    try {
      const result = await installToSkillLibrary(
        { db: rawDb, libraryDb },
        {
          sourceUrl: source.repoUrl,
          deepPick: directory,
          env,
          branch: source.branch,
          onProgress: emitProgress,
        },
      );
      if (
        result.status === "clone-failed" &&
        isGithubHttps(source.repoUrl)
      ) {
        // Codeload tarball has no .git; it lands as a plain directory.
        // codeload tarball 没有 .git；以普通目录进库。
        emitProgress("resolving", "downloading-repository-archive");
        const temp = fs.mkdtempSync(
          path.join(os.tmpdir(), "skill-lib-codeload-"),
        );
        try {
          const { host, owner, repo } = parseGithubUrl(source.repoUrl);
          await cloneGitRepoWithCodeloadFallback({
            host,
            owner,
            repo,
            cloneUrl: source.repoUrl,
            branch: source.branch,
            repoDir: temp,
          });
          const fallback = await installToSkillLibrary(
            { db: rawDb, libraryDb },
            {
              sourceUrl: source.repoUrl,
              deepPick: directory,
              copySource: { fromDir: temp },
              onProgress: emitProgress,
            },
          );
          return toOperationResult(rawDb, request, fallback);
        } finally {
          fs.rmSync(temp, { recursive: true, force: true });
        }
      }
      return toOperationResult(rawDb, request, result);
    } finally {
      await cleanup();
    }
  }

  if (source.kind === "remote-zip" || source.kind === "local-zip") {
    try {
      emitProgress("staging", "writing-install");
      let bytes: Uint8Array;
      if (source.kind === "local-zip") {
        bytes = new Uint8Array(fs.readFileSync(source.filePath));
      } else {
        const response = await fetch(source.zipUrl);
        if (!response.ok) {
          return failure(
            request,
            "SOURCE_UNAVAILABLE",
            "resolving",
            `zip download failed: ${response.status}`,
          );
        }
        bytes = new Uint8Array(await response.arrayBuffer());
      }
      const temp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-zip-"));
      try {
        await extractSkillZipArchive(bytes, temp);
        const archiveName =
          source.kind === "local-zip"
            ? source.filePath
            : source.zipUrl;
        const result = await installToSkillLibrary(
          { db: rawDb, libraryDb },
          {
            sourceUrl: `zip://${path.basename(archiveName)}`,
            copySource: { fromDir: temp },
            onProgress: emitProgress,
          },
        );
        return toOperationResult(rawDb, request, result);
      } finally {
        fs.rmSync(temp, { recursive: true, force: true });
      }
    } catch (error) {
      return failure(
        request,
        "INVALID_PACKAGE",
        "validation",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (source.kind === "local-directory") {
    const result = await installToSkillLibrary(
      { db: rawDb, libraryDb },
      {
        sourceUrl: `local://${source.directory}`,
        copySource: { fromDir: source.directory },
        onProgress: emitProgress,
      },
    );
    return toOperationResult(rawDb, request, result);
  }

  // content / files payloads: write into a fresh temp dir, land as plain.
  emitProgress("staging", "writing-install");
  let temp: string;
  if (source.kind === "files") {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-files-"));
    for (const file of source.files) {
      const target = path.join(temp, ...file.path.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        typeof file.content === "string"
          ? file.content
          : Buffer.from(file.content),
      );
    }
  } else {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-content-"));
    fs.writeFileSync(path.join(temp, "SKILL.md"), source.content, "utf8");
  }
  try {
    const slug =
      request.registrySkill.slug ?? request.registrySkill.name ?? "skill";
    const result = await installToSkillLibrary(
      { db: rawDb, libraryDb },
      {
        sourceUrl: `content://${slug}`,
        copySource: { fromDir: temp },
        onProgress: emitProgress,
      },
    );
    return toOperationResult(rawDb, request, result);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export function isLibraryInstallSupported(
  rawDb: Database.Database | null,
): boolean {
  return Boolean(rawDb && isSkillLibraryActive(rawDb));
}

/** Library-bound rows update via the M6 git flow, not this lifecycle. */
export function libraryUpdateUnsupported(
  rawDb: Database.Database,
  skillId: string | undefined,
): boolean {
  if (!isSkillLibraryActive(rawDb) || !skillId) return false;
  const row = rawDb
    .prepare(
      "SELECT library_root_id FROM skills WHERE id = ? AND library_root_id IS NOT NULL",
    )
    .get(skillId);
  return Boolean(row);
}
