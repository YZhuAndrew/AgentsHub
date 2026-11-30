import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/main/services/network-proxy", async () => {
  const actual = await vi.importActual<typeof import("../src/main/services/network-proxy")>(
    "../src/main/services/network-proxy",
  );
  return { ...actual, buildGitSpawnEnv: async () => ({}) };
});
vi.mock("../src/main/services/skill-installer-utils", async () => {
  const actual = await vi.importActual<typeof import("../src/main/services/skill-installer-utils")>(
    "../src/main/services/skill-installer-utils",
  );
  return { ...actual, createGithubCloneAuth: async () => null };
});

import type { Database } from "@agentshub/db";
import { closeDatabase, initDatabase, SkillLibraryDB } from "@agentshub/db";
import type { SkillPackageOperationRequest } from "@agentshub/shared/types";

import { runLibraryInstall } from "../../../src/main/services/skill-library-install-service";
import { setSkillLibraryDbAccessor } from "../../../src/main/services/skill-library-resolve";

function run(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function makeGitRequest(
  repoUrl: string,
  overrides?: Partial<SkillPackageOperationRequest>,
): SkillPackageOperationRequest {
  return {
    operation: "install",
    registrySkill: {
      slug: "probe-skill",
      name: "probe-skill",
      description: "",
      category: "office",
      tags: [],
      version: "1.0.0",
      author: "t",
      source_url: repoUrl,
      content_url: "",
    } as SkillPackageOperationRequest["registrySkill"],
    source: { kind: "remote-git", repoUrl },
    content: "",
    ...overrides,
  };
}

describe("runLibraryInstall (service)", () => {
  let root: string;
  let libraryDir: string;
  let rawDb: Database.Database;

  beforeEach(async () => {
    closeDatabase();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-lib-install-svc-"));
    libraryDir = path.join(root, "library");
    fs.mkdirSync(libraryDir, { recursive: true });
    rawDb = initDatabase(path.join(root, "prompthub.db"));
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(
        "skillLibraryRoots",
        JSON.stringify([{ id: "lib_svc", path: libraryDir, addedAt: "" }]),
      );
    rawDb
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("skillLibraryMigrationState", JSON.stringify("completed"));
    setSkillLibraryDbAccessor(() => rawDb);
  });

  function seedRemote(repoName: string): string {
    const bare = path.join(root, `${repoName}.git`);
    run(root, ["init", "--bare", "-b", "main", bare]);
    const work = path.join(root, `seed-${repoName}`);
    fs.mkdirSync(work, { recursive: true });
    run(work, ["init", "-b", "main"]);
    fs.writeFileSync(
      path.join(work, "SKILL.md"),
      `---\nname: ${repoName}\ndescription: seeded\n---\n\nbody\n`,
    );
    run(work, ["add", "."]);
    run(work, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "s"]);
    run(work, ["remote", "add", "origin", bare]);
    run(work, ["push", "-q", "origin", "main"]);
    return bare;
  }

  it("clones a remote-git source into the library and completes", async () => {
    const bare = seedRemote("svc-clone");
    const result = await runLibraryInstall(
      rawDb,
      makeGitRequest(bare),
      undefined,
    );
    expect(result.status).toBe("completed");
    if (result.status === "completed") {
      expect(result.skill.name).toBe("svc-clone");
    }
    expect(fs.existsSync(path.join(libraryDir, "svc-clone", ".git"))).toBe(
      true,
    );
    // Canonical publication stays silent: no bundle appears in data/skills.
    expect(fs.existsSync(path.join(root, "data"))).toBe(false);
  });

  it("maps a failed clone to SOURCE_UNAVAILABLE without leaving debris", async () => {
    const result = await runLibraryInstall(
      rawDb,
      makeGitRequest(path.join(root, "missing.git")),
      undefined,
    );
    expect(result.status).toBe("failed");
    if (result.status === "failed") {
      expect(result.failure.code).toBe("SOURCE_UNAVAILABLE");
    }
    const stray = fs
      .readdirSync(libraryDir)
      .filter((name) => name.startsWith("."));
    expect(stray).toEqual([]);
  });

  it("lands content payloads as a plain directory", async () => {
    const result = await runLibraryInstall(rawDb, {
      operation: "install",
      registrySkill: {
        slug: "content-skill",
        name: "content-skill",
        description: "",
        category: "office",
        tags: [],
        version: "1.0.0",
        author: "t",
        source_url: "",
        content_url: "",
      } as SkillPackageOperationRequest["registrySkill"],
      source: {
        kind: "content",
        sourceUrl: "https://raw.example/x/SKILL.md",
        content: "---\nname: content-skill\ndescription: c\n---\n\nbody\n",
      },
      content: "---\nname: content-skill\ndescription: c\n---\n\nbody\n",
    });
    expect(result.status).toBe("completed");
    const target = path.join(libraryDir, "content-skill");
    expect(fs.existsSync(path.join(target, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".git"))).toBe(false);
  });

  it("rejects updates for library-bound rows with a clear code", async () => {
    // Library-mode update flows land with the M6 ff-merge work; the gate
    // must reject clearly rather than stage-swap the user's git repo.
    // 库绑定行的更新走 M6 的 ff-merge；此处必须明确拒绝而非暂存替换用户的
    // git 仓库。
    const { libraryUpdateUnsupported } = await import("../../../src/main/services/skill-library-install-service");
    const libraryDb = new SkillLibraryDB(rawDb);
    libraryDb.insertLibraryRow({
      id: "77777777-7777-4777-8777-777777777777",
      name: "bound",
      library_root_id: "lib_svc",
      library_path: "bound",
      library_state: "active",
    });
    expect(
      libraryUpdateUnsupported(rawDb, "77777777-7777-4777-8777-777777777777"),
    ).toBe(true);
    expect(libraryUpdateUnsupported(rawDb, undefined)).toBe(false);
  });
});
