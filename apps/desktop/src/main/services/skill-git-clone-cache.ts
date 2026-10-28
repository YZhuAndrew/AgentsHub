import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getCacheDir } from "@agentshub/core";

import {
  cloneGitRepoWithCodeloadFallback,
  type CodeloadFallbackParams,
} from "./skill-git-codeload";

/**
 * Short-TTL staging cache for remote git Skill clones. The source-update
 * flow clones the same repository twice per apply (review snapshot, then
 * materialization); on networks where github.com git transport stalls until
 * the 60s inactivity budget, each redundant clone costs minutes. Entries are
 * reused within the TTL so one clone serves the whole update flow — and any
 * sibling Skill resolved from the same repository.
 *
 * The cache lives under getCacheDir() (disposable app-cache territory), never
 * inside the canonical data/ authority tree or the skill container
 * projection. Clone failures are never cached; readers always observe the
 * same committed clone the review diff was built from within the TTL window.
 */

export const SKILL_CLONE_CACHE_TTL_MS = 5 * 60 * 1000;
export const SKILL_CLONE_CACHE_MAX_ENTRIES = 4;
const STALE_SWEEP_TTL_MULTIPLIER = 2;

export interface SkillCloneCacheInput {
  host: string;
  owner: string;
  repo: string;
  cloneUrl: string;
  branch?: string;
  onProgress?: (progress: { percent?: number }) => void;
  onStageMessage?: (message: string) => void;
}

export interface SkillCloneCacheDependencies {
  clone?: (params: CodeloadFallbackParams) => Promise<void>;
  now?: () => number;
  ttlMs?: number;
}

interface SkillCloneCacheEntry {
  repoDir: string;
  createdAt: number;
  active: boolean;
  eviction: NodeJS.Timeout | null;
}

const entries = new Map<string, SkillCloneCacheEntry>();
const tails = new Map<string, Promise<unknown>>();
let sweepPromise: Promise<void> | null = null;

/** Stable cache key: github case-insensitivity is normalized away. */
export function buildSkillCloneCacheKey(input: {
  host: string;
  owner: string;
  repo: string;
  branch?: string;
}): string {
  const branch = input.branch?.trim();
  return [
    input.host.trim().toLowerCase(),
    input.owner.trim().toLowerCase(),
    input.repo.trim().toLowerCase(),
    branch ? branch : "HEAD",
  ].join("/");
}

export async function clearSkillCloneCache(): Promise<void> {
  for (const entry of entries.values()) {
    if (entry.eviction) clearTimeout(entry.eviction);
    await fs.rm(entry.repoDir, { recursive: true, force: true }).catch(
      () => {},
    );
  }
  entries.clear();
  tails.clear();
  sweepPromise = null;
}

function cloneCacheRoot(): string {
  return path.join(getCacheDir(), "skill-clone-cache");
}

async function directoryExists(repoDir: string): Promise<boolean> {
  try {
    return (await fs.stat(repoDir)).isDirectory();
  } catch {
    return false;
  }
}

function sanitizeDirPrefix(value: string): string {
  const sanitized = value
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized || "repo";
}

function armEviction(key: string, entry: SkillCloneCacheEntry, ttlMs: number) {
  if (entry.eviction) clearTimeout(entry.eviction);
  const remaining = entry.createdAt + ttlMs - Date.now();
  entry.eviction = setTimeout(
    () => {
      void (async () => {
        if (entry.active) {
          armEviction(key, entry, ttlMs);
          return;
        }
        entries.delete(key);
        await fs.rm(entry.repoDir, { recursive: true, force: true }).catch(
          () => {},
        );
      })();
    },
    Math.max(remaining, 0),
  );
  entry.eviction.unref?.();
}

function evictEntry(key: string): Promise<void> {
  const entry = entries.get(key);
  if (!entry) return Promise.resolve();
  if (entry.eviction) clearTimeout(entry.eviction);
  entries.delete(key);
  return fs.rm(entry.repoDir, { recursive: true, force: true }).catch(
    () => {},
  );
}

function evictOldestOverflow(maxEntries: number): void {
  while (entries.size > maxEntries) {
    let oldestKey: string | null = null;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [key, entry] of entries) {
      if (entry.active) continue;
      if (entry.createdAt < oldestAt) {
        oldestAt = entry.createdAt;
        oldestKey = key;
      }
    }
    if (!oldestKey) return;
    void evictEntry(oldestKey);
  }
}

/**
 * One-shot per-process sweep: crash or force-quit can leave clone
 * directories behind with no Map entry to evict them; directories older
 * than 2x the TTL are guaranteed unreferenced by any live flow.
 */
function sweepStaleDirectoriesOnce(): Promise<void> {
  sweepPromise ??= (async () => {
    const root = cloneCacheRoot();
    const cutoff = Date.now() - SKILL_CLONE_CACHE_TTL_MS * 2;
    const names = await fs.readdir(root).catch(() => [] as string[]);
    for (const name of names) {
      const dir = path.join(root, name);
      const stats = await fs.stat(dir).catch(() => null);
      if (stats?.isDirectory() && stats.mtimeMs < cutoff) {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  })();
  return sweepPromise;
}

function serializePerKey<T>(key: string, run: () => Promise<T>): Promise<T> {
  const prior = tails.get(key);
  const gate = prior ? prior.catch(() => {}) : Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chain = gate.then(() => mine);
  tails.set(key, chain);
  return gate.then(async () => {
    try {
      return await run();
    } finally {
      release();
      if (tails.get(key) === chain) tails.delete(key);
    }
  });
}

async function cloneIntoCacheRoot(
  key: string,
  input: SkillCloneCacheInput,
  clone: (params: CodeloadFallbackParams) => Promise<void>,
  now: () => number,
  ttlMs: number,
): Promise<SkillCloneCacheEntry> {
  const root = cloneCacheRoot();
  await fs.mkdir(root, { recursive: true });
  const repoDir = await fs.mkdtemp(
    path.join(root, `${sanitizeDirPrefix(`${input.owner}-${input.repo}`)}-`),
  );
  try {
    // Mirror the historical progress sequence: the clone stage message is
    // emitted exactly when a clone (not a cache hit) is about to run.
    input.onStageMessage?.("cloning-repository");
    await clone({
      host: input.host,
      owner: input.owner,
      repo: input.repo,
      cloneUrl: input.cloneUrl,
      branch: input.branch,
      repoDir,
      onProgress: input.onProgress,
      onStageMessage: input.onStageMessage,
    });
  } catch (error) {
    await fs.rm(repoDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  const entry: SkillCloneCacheEntry = {
    repoDir,
    createdAt: now(),
    active: false,
    eviction: null,
  };
  entries.set(key, entry);
  evictOldestOverflow(SKILL_CLONE_CACHE_MAX_ENTRIES);
  const stored = entries.get(key);
  if (stored) armEviction(key, stored, ttlMs);
  return entry;
}

/**
 * Run `read` against a cached clone of the requested repository, cloning
 * through `cloneGitRepoWithCodeloadFallback` only on cache miss. A read
 * failure against a cached directory evicts it and falls back to exactly
 * one fresh clone; all other errors (including clone failures) propagate.
 */
export async function withCachedSkillRepoClone<T>(
  input: SkillCloneCacheInput,
  read: (repoDir: string) => Promise<T>,
  dependencies: SkillCloneCacheDependencies = {},
): Promise<T> {
  const clone = dependencies.clone ?? cloneGitRepoWithCodeloadFallback;
  const now = dependencies.now ?? Date.now;
  const ttlMs = dependencies.ttlMs ?? SKILL_CLONE_CACHE_TTL_MS;
  const key = buildSkillCloneCacheKey(input);
  await sweepStaleDirectoriesOnce();
  return serializePerKey(key, async () => {
    const cached = entries.get(key);
    if (
      cached &&
      now() - cached.createdAt < ttlMs &&
      (await directoryExists(cached.repoDir))
    ) {
      cached.active = true;
      try {
        return await read(cached.repoDir);
      } catch {
        // The staged clone is unusable (truncated/corrupted); never surface
        // cache noise — evict and retry once against a fresh clone.
        await evictEntry(key);
      } finally {
        cached.active = false;
      }
    }
    const entry = await cloneIntoCacheRoot(key, input, clone, now, ttlMs);
    entry.active = true;
    try {
      return await read(entry.repoDir);
    } finally {
      entry.active = false;
    }
  });
}
