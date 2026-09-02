import { readGithubTokenSetting } from "../settings/settings-readers";
import { initDatabase } from "../database";
import { fetchRemoteBytes } from "./skill-installer-remote";
import { gitClone } from "./skill-installer-utils";
import { extractSkillTarGzArchive } from "./skill-tar-extractor";

/**
 * git clone with a codeload tarball fallback for github.com repositories.
 *
 * Field networks that DNS-hijack github.com starve `git clone` (documented
 * 2026-08-16) even with the extended clone budget; the codeload tarball is a
 * single HTTPS GET from the same provider and often survives. The fallback
 * only applies to github.com and never masks the original clone error.
 */

export interface CodeloadFallbackParams {
  host: string;
  owner: string;
  repo: string;
  cloneUrl: string;
  branch?: string;
  repoDir: string;
  onProgress?: (progress: { percent?: number }) => void;
  /** Renderer progress token; defaults to the clone token. */
  onStageMessage?: (message: string) => void;
}

export function buildCodeloadTarballUrl(params: {
  host: string;
  owner: string;
  repo: string;
  branch?: string;
}): string | null {
  // codeload only exists for github.com; self-hosted Gitea keeps git
  // transport and its own URL validation.
  if (params.host.toLowerCase() !== "github.com") return null;
  if (!params.owner || !params.repo) return null;
  // codeload resolves raw refs (branch names and tags) like git does.
  const ref = params.branch?.trim() || "HEAD";
  return `https://codeload.github.com/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/tar.gz/${encodeURIComponent(ref)}`;
}

async function readGithubToken(): Promise<string | null> {
  try {
    const db = initDatabase();
    if (db && typeof db.prepare === "function") {
      return readGithubTokenSetting(db);
    }
  } catch {
    // Settings unavailable (early startup, tests): fetch unauthenticated.
  }
  return null;
}

export async function cloneGitRepoWithCodeloadFallback(
  params: CodeloadFallbackParams,
): Promise<void> {
  try {
    if (params.onProgress) {
      await gitClone(
        params.cloneUrl,
        params.repoDir,
        params.branch,
        (percent) => params.onProgress?.({ percent: percent.percent }),
      );
    } else {
      await gitClone(params.cloneUrl, params.repoDir, params.branch);
    }
    return;
  } catch (cloneError) {
    const tarballUrl = buildCodeloadTarballUrl(params);
    if (!tarballUrl) {
      throw cloneError;
    }
    params.onStageMessage?.("downloading-repository-archive");
    try {
      const githubToken = await readGithubToken();
      const archiveBytes = await fetchRemoteBytes(tarballUrl, 0, {
        // fetchRemoteBytes drops the token on any redirect away from the
        // auth host allowlist; codeload is on that allowlist.
        githubToken,
      });
      await extractSkillTarGzArchive(archiveBytes, params.repoDir, {
        stripTopLevelDir: true,
      });
    } catch {
      // Never mask the clone failure with a fallback diagnostic.
      throw cloneError;
    }
  }
}
