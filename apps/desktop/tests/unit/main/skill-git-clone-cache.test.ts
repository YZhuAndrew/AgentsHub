import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getCacheDir } from "@agentshub/core";

import {
  configureRuntimePaths,
  resetRuntimePaths,
} from "../../../src/main/runtime-paths";
import {
  buildSkillCloneCacheKey,
  clearSkillCloneCache,
  SKILL_CLONE_CACHE_MAX_ENTRIES,
  withCachedSkillRepoClone,
  type SkillCloneCacheDependencies,
  type SkillCloneCacheInput,
} from "../../../src/main/services/skill-git-clone-cache";

let tmpDir: string;

const BASE_INPUT: SkillCloneCacheInput = {
  host: "github.com",
  owner: "YZhu",
  repo: "Skills",
  cloneUrl: "https://github.com/YZhu/Skills.git",
};

function createCloneMock() {
  return vi.fn(async (params: { repoDir: string }) => {
    await fs.writeFile(
      path.join(params.repoDir, "SKILL.md"),
      `# staged ${params.repoDir}`,
      "utf8",
    );
  });
}

function createDeps(
  clone: ReturnType<typeof createCloneMock>,
  overrides: Partial<SkillCloneCacheDependencies> = {},
): SkillCloneCacheDependencies {
  return { clone, ...overrides };
}

function cloneCacheRoot(): string {
  return path.join(getCacheDir(), "skill-clone-cache");
}

async function readMarker(repoDir: string): Promise<string> {
  return fs.readFile(path.join(repoDir, "SKILL.md"), "utf8");
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "skill-clone-cache-"));
  configureRuntimePaths({ userDataPath: tmpDir });
  await clearSkillCloneCache();
});

afterEach(async () => {
  await clearSkillCloneCache();
  resetRuntimePaths();
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

describe("buildSkillCloneCacheKey", () => {
  it("normalizes host, owner, repo case and empty branches", () => {
    expect(
      buildSkillCloneCacheKey({
        host: "GitHub.com",
        owner: "YZhu",
        repo: "Skills",
        branch: "  ",
      }),
    ).toBe("github.com/yzhu/skills/HEAD");
    expect(
      buildSkillCloneCacheKey({
        host: "github.com",
        owner: "yzhu",
        repo: "skills",
        branch: undefined,
      }),
    ).toBe("github.com/yzhu/skills/HEAD");
    expect(
      buildSkillCloneCacheKey({
        host: "github.com",
        owner: "yzhu",
        repo: "skills",
        branch: "main",
      }),
    ).toBe("github.com/yzhu/skills/main");
  });
});

describe("withCachedSkillRepoClone", () => {
  it("clones once and reuses the same staging directory within the ttl", async () => {
    const clone = createCloneMock();
    const seen: string[] = [];
    const first = await withCachedSkillRepoClone(
      BASE_INPUT,
      async (repoDir) => {
        seen.push(await readMarker(repoDir));
        return repoDir;
      },
      createDeps(clone),
    );
    const second = await withCachedSkillRepoClone(
      BASE_INPUT,
      async (repoDir) => {
        seen.push(await readMarker(repoDir));
        return repoDir;
      },
      createDeps(clone),
    );
    expect(clone).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(seen[0]).toBe(seen[1]);
  });

  it("re-clones after the injected ttl expires", async () => {
    const clone = createCloneMock();
    let nowMs = 1_000;
    const deps = createDeps(clone, { now: () => nowMs, ttlMs: 1_000 });
    await withCachedSkillRepoClone(BASE_INPUT, async () => "first", deps);
    nowMs += 1_001;
    await withCachedSkillRepoClone(BASE_INPUT, async () => "second", deps);
    expect(clone).toHaveBeenCalledTimes(2);
  });

  it("re-clones when the cached staging directory vanished", async () => {
    const clone = createCloneMock();
    await withCachedSkillRepoClone(
      BASE_INPUT,
      async () => "first",
      createDeps(clone),
    );
    const stagedDir = path.dirname(
      (clone.mock.calls[0]?.[0]?.repoDir as string) ?? "",
    );
    await fs.rm(stagedDir, { recursive: true, force: true });
    await withCachedSkillRepoClone(
      BASE_INPUT,
      async () => "second",
      createDeps(clone),
    );
    expect(clone).toHaveBeenCalledTimes(2);
  });

  it("evicts a poisoned cache entry and retries once on a fresh clone", async () => {
    const clone = createCloneMock();
    const firstDir = await withCachedSkillRepoClone(
      BASE_INPUT,
      (repoDir) => Promise.resolve(repoDir),
      createDeps(clone),
    );
    let secondRead = true;
    const result = await withCachedSkillRepoClone(
      BASE_INPUT,
      async (repoDir) => {
        if (secondRead) {
          secondRead = false;
          throw new Error("cached directory is unusable");
        }
        return repoDir;
      },
      createDeps(clone),
    );
    expect(clone).toHaveBeenCalledTimes(2);
    expect(result).not.toBe(firstDir);
    expect(await readMarker(result)).toContain("staged");
  });

  it("propagates the clone error when the post-eviction retry clone fails", async () => {
    const clone = vi.fn<
      (params: { repoDir: string }) => Promise<void>,
      []
    >();
    let calls = 0;
    clone.mockImplementation(async (params: { repoDir: string }) => {
      calls += 1;
      if (calls === 1) {
        await fs.writeFile(path.join(params.repoDir, "SKILL.md"), "one");
        return;
      }
      throw new Error("network down");
    });
    await withCachedSkillRepoClone(
      BASE_INPUT,
      (repoDir) => Promise.resolve(repoDir),
      createDeps(clone),
    );
    await expect(
      withCachedSkillRepoClone(
        BASE_INPUT,
        async (repoDir) => {
          throw new Error("cached directory is unusable");
        },
        createDeps(clone),
      ),
    ).rejects.toThrow("network down");
    expect(clone).toHaveBeenCalledTimes(2);
    const leftovers = await fs.readdir(cloneCacheRoot());
    expect(leftovers).toEqual([]);
  });

  it("never caches a failed clone and cleans its staging directory", async () => {
    const clone = vi.fn<
      (params: { repoDir: string }) => Promise<void>,
      []
    >();
    clone.mockRejectedValue(new Error("clone budget exceeded"));
    await expect(
      withCachedSkillRepoClone(
        BASE_INPUT,
        async () => "unreachable",
        createDeps(clone),
      ),
    ).rejects.toThrow("clone budget exceeded");
    expect(await fs.readdir(cloneCacheRoot())).toEqual([]);
    await withCachedSkillRepoClone(
      BASE_INPUT,
      async () => "retry",
      createDeps(createCloneMock()),
    );
  });

  it("serializes concurrent same-key readers into a single clone", async () => {
    let releaseClone: (() => void) | null = null;
    const clone = vi.fn(
      (params: { repoDir: string }): Promise<void> =>
        new Promise((resolve) => {
          releaseClone = () => {
            void fs
              .writeFile(path.join(params.repoDir, "SKILL.md"), "staged")
              .then(resolve);
          };
        }),
    );
    const deps = createDeps(clone);
    const first = withCachedSkillRepoClone(
      BASE_INPUT,
      async () => "first",
      deps,
    );
    const second = withCachedSkillRepoClone(
      BASE_INPUT,
      async () => "second",
      deps,
    );
    await vi.waitFor(() => {
      expect(releaseClone).not.toBeNull();
    });
    releaseClone?.();
    expect(await Promise.all([first, second])).toEqual(["first", "second"]);
    expect(clone).toHaveBeenCalledTimes(1);
  });

  it("evicts the oldest idle entry beyond the cache entry limit", async () => {
    const clone = createCloneMock();
    const deps = createDeps(clone);
    const keys: SkillCloneCacheInput[] = Array.from(
      { length: SKILL_CLONE_CACHE_MAX_ENTRIES + 1 },
      (_, index) => ({
        ...BASE_INPUT,
        owner: `owner${index}`,
        cloneUrl: `https://github.com/owner${index}/Skills.git`,
      }),
    );
    for (const input of keys) {
      await withCachedSkillRepoClone(input, async () => "seed", deps);
    }
    const perKeyCounts = (): number[] =>
      keys.map(
        (input) =>
          clone.mock.calls.filter(
            (call) => call[0]?.owner === input.owner,
          ).length,
      );
    // Re-running the very first repository must clone again: its entry was
    // the oldest and was evicted when the fifth repository arrived.
    await withCachedSkillRepoClone(keys[0], async () => "again", deps);
    const counts = perKeyCounts();
    expect(counts[0]).toBe(2);
    expect(counts.slice(1)).toEqual([1, 1, 1, 1]);
  });

  it("removes the staging directory once the eviction timer fires", async () => {
    const clone = createCloneMock();
    let stagedDir: string | null = null;
    await withCachedSkillRepoClone(
      BASE_INPUT,
      async (repoDir) => {
        stagedDir = repoDir;
        return repoDir;
      },
      createDeps(clone, { ttlMs: 30 }),
    );
    expect(stagedDir).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 150));
    await expect(fs.stat(stagedDir!)).rejects.toThrow();
    expect(clone).toHaveBeenCalledTimes(1);
  }, 5000);

  it("sweeps stale leftover directories on first use", async () => {
    const staleDir = path.join(cloneCacheRoot(), "owner-repo-stale");
    await fs.mkdir(staleDir, { recursive: true });
    const staleTime = new Date(Date.now() - 30 * 60 * 1000);
    await fs.utimes(staleDir, staleTime, staleTime);
    const clone = createCloneMock();
    await withCachedSkillRepoClone(
      BASE_INPUT,
      async () => "ok",
      createDeps(clone),
    );
    await expect(fs.stat(staleDir)).rejects.toThrow();
    const leftovers = await fs.readdir(cloneCacheRoot());
    expect(leftovers).toHaveLength(1);
  });

  it("defers eviction while a cached read is still active", async () => {
    const clone = createCloneMock();
    let stagedDir: string | null = null;
    await withCachedSkillRepoClone(
      BASE_INPUT,
      (repoDir) => Promise.resolve(repoDir),
      createDeps(clone, { ttlMs: 40 }),
    );
    // A read that outlives the ttl: the timer must re-arm, not delete.
    const slowRead = withCachedSkillRepoClone(
      BASE_INPUT,
      async (repoDir) => {
        stagedDir = repoDir;
        await new Promise((resolve) => setTimeout(resolve, 120));
        return repoDir;
      },
      createDeps(clone, { ttlMs: 40 }),
    );
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(stagedDir).not.toBeNull();
    await expect(fs.stat(stagedDir!)).resolves.toBeTruthy();
    expect(await slowRead).toBe(stagedDir);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect(fs.stat(stagedDir!)).rejects.toThrow();
  }, 5000);

  it("clearSkillCloneCache removes every staging directory", async () => {
    const clone = createCloneMock();
    const stagedDir = await withCachedSkillRepoClone(
      BASE_INPUT,
      (repoDir) => Promise.resolve(repoDir),
      createDeps(clone),
    );
    await clearSkillCloneCache();
    await expect(fs.stat(stagedDir)).rejects.toThrow();
  });
});
