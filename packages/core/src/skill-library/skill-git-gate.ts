/**
 * Concurrency gate for skill-library git operations: one mutex per repo
 * working directory plus a bounded fetch slot pool. Every exported git
 * operation in `skill-git-operations.ts` goes through this gate so a batch
 * check can never run two fetches on the same repository, or more than two
 * fetches at once, no matter which surface (IPC, CLI, wizard) called in.
 * 技能库 git 操作的并发门闸：每个仓库工作目录一把互斥锁，fetch 共享一个
 * 有上限的槽池。skill-git-operations.ts 的每个导出操作都经由该门闸，无论
 * 调用方是 IPC、CLI 还是向导，都不会对同一仓库并发执行两条 fetch，也不会
 * 同时运行超过两条 fetch。
 */

export interface SkillGitGate {
  /** Serialize tasks per repo working directory. */
  runExclusive<T>(repoPath: string, task: () => Promise<T>): Promise<T>;
  /** Run a network fetch under the bounded slot pool. */
  runFetch<T>(task: () => Promise<T>): Promise<T>;
}

export interface SkillGitGateOptions {
  /** Maximum concurrent fetches; the design fixes it at 2. */
  fetchConcurrency?: number;
}

const DEFAULT_FETCH_CONCURRENCY = 2;

export function createSkillGitGate(
  options: SkillGitGateOptions = {},
): SkillGitGate {
  const fetchConcurrency = Math.max(
    1,
    options.fetchConcurrency ?? DEFAULT_FETCH_CONCURRENCY,
  );
  const tails = new Map<string, Promise<unknown>>();
  let fetchSlotsUsed = 0;
  const fetchWaiters: Array<() => void> = [];

  function acquireFetchSlot(): Promise<void> {
    if (fetchSlotsUsed < fetchConcurrency) {
      fetchSlotsUsed += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      fetchWaiters.push(() => {
        fetchSlotsUsed += 1;
        resolve();
      });
    });
  }

  function releaseFetchSlot(): void {
    fetchSlotsUsed -= 1;
    const waiter = fetchWaiters.shift();
    if (waiter) waiter();
  }

  return {
    async runExclusive<T>(repoPath: string, task: () => Promise<T>): Promise<T> {
      const key = `${repoPath}`;
      const prior = tails.get(key);
      const gate = prior ? prior.catch(() => undefined) : Promise.resolve();
      const next = gate.then(task);
      const tail = next.catch(() => undefined);
      tails.set(key, tail);
      void tail.finally(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return next;
    },

    async runFetch<T>(task: () => Promise<T>): Promise<T> {
      await acquireFetchSlot();
      try {
        return await task();
      } finally {
        releaseFetchSlot();
      }
    },
  };
}

/** Process-wide gate shared by all skill-library git operations. */
export const skillGitGate: SkillGitGate = createSkillGitGate();
