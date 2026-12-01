import { describe, expect, it } from "vitest";

import { createSkillGitGate } from "../src/skill-library/skill-git-gate";

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = () => res();
  });
  return { promise, resolve };
}

describe("createSkillGitGate", () => {
  it("serializes operations on the same repo path", async () => {
    const gate = createSkillGitGate();
    let active = 0;
    let maxActive = 0;
    const first = deferred();
    const second = deferred();

    const task = (
      gate2: { resolve: () => void },
      next: { promise: Promise<void> },
    ) =>
      async (): Promise<string> => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        gate2.resolve();
        await next.promise;
        active -= 1;
        return "done";
      };

    const runA = gate.runExclusive("/repo/a", task(first, second));
    await first.promise;
    const runA2 = gate.runExclusive("/repo/a", async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      active -= 1;
      return "done-2";
    });
    // The second operation on the same repo must wait for the first.
    await Promise.resolve();
    expect(active).toBe(1);

    second.resolve();
    await Promise.all([runA, runA2]);
    expect(maxActive).toBe(1);
  });

  it("runs operations on different repo paths concurrently", async () => {
    const gate = createSkillGitGate();
    const release = deferred();
    let active = 0;
    let maxActive = 0;
    const run = (repo: string) =>
      gate.runExclusive(repo, async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await release.promise;
        active -= 1;
        return repo;
      });
    const both = Promise.all([run("/repo/a"), run("/repo/b")]);
    await Promise.resolve();
    expect(maxActive).toBe(2);
    release.resolve();
    await both;
  });

  it("caps concurrent fetch slots at two by default", async () => {
    const gate = createSkillGitGate();
    const release = deferred();
    let active = 0;
    let maxActive = 0;
    const run = () =>
      gate.runFetch(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await release.promise;
        active -= 1;
      });
    const all = Promise.all(Array.from({ length: 4 }, run));
    // Let every queued worker start before releasing the slots.
    await Promise.resolve();
    await Promise.resolve();
    expect(maxActive).toBe(2);
    release.resolve();
    await all;
  });

  it("propagates task failures without leaking the slot or the mutex", async () => {
    const gate = createSkillGitGate();
    await expect(
      gate.runExclusive("/repo/a", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrowError("boom");
    await expect(
      gate.runFetch(async () => {
        throw new Error("fetch boom");
      }),
    ).rejects.toThrowError("fetch boom");
    // The freed mutex still accepts follow-up work on the same repo.
    await expect(
      gate.runExclusive("/repo/a", async () => "recovered"),
    ).resolves.toBe("recovered");
  });
});
