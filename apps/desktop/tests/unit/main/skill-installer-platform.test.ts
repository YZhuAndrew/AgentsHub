/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const linkAtomicSpy = vi.hoisted(() => vi.fn(async () => undefined));
const fsMocks = vi.hoisted(() => ({
  mkdir: vi.fn(),
  cp: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  lstat: vi.fn(),
  rm: vi.fn(),
  unlink: vi.fn(async () => undefined),
  symlink: vi.fn(),
  realpath: vi.fn(),
}));

const internalMocks = vi.hoisted(() => ({
  getSkillsDirAccessor: vi.fn(() => "/prompthub/skills"),
  initSkillsDir: vi.fn().mockResolvedValue(undefined),
  validateSkillName: vi.fn(),
  fileExists: vi.fn(),
  getErrorCode: vi.fn((error: unknown) =>
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : undefined,
  ),
}));

const repoMocks = vi.hoisted(() => ({
  saveContentToLocalRepo: vi
    .fn()
    .mockResolvedValue("/prompthub/skills/demo-skill"),
  readLocalRepoFileBuffersByPath: vi.fn().mockResolvedValue([]),
  isInternalSkillRepoEntry: vi.fn(() => false),
}));

const utilsMocks = vi.hoisted(() => ({
  getPlatformSkillsDir: vi.fn(() => "/platform/skills"),
  getCustomAgentPlatforms: vi.fn(() => []),
  getConfiguredBuiltinAgentPlatformIds: vi.fn(() => []),
  validateMCPConfig: vi.fn(),
}));

const cherryStudioMocks = vi.hoisted(() => ({
  getCherryStudioSkillStatus: vi.fn().mockResolvedValue(true),
  installCherryStudioSkill: vi.fn().mockResolvedValue(undefined),
  isCherryStudioPlatform: vi.fn(
    (platformId: string) => platformId === "cherry-studio",
  ),
  uninstallCherryStudioSkill: vi.fn().mockResolvedValue(undefined),
  resolveCherryStudioSkillTargetDir: vi.fn(
    (platform: unknown, skillName: string) =>
      `/cherry/skills/${skillName}`,
  ),
}));

vi.mock("fs/promises", () => fsMocks);
vi.mock("@agentshub/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@agentshub/core")>()),
  linkRepoToTargetAtomic: linkAtomicSpy,
}));

vi.mock("../../../src/main/services/skill-installer-internal", () => ({
  getSkillsDirAccessor: internalMocks.getSkillsDirAccessor,
  initSkillsDir: internalMocks.initSkillsDir,
  validateSkillName: internalMocks.validateSkillName,
  fileExists: internalMocks.fileExists,
  getErrorCode: internalMocks.getErrorCode,
}));

vi.mock("../../../src/main/services/skill-installer-repo", () => ({
  saveContentToLocalRepo: repoMocks.saveContentToLocalRepo,
  readLocalRepoFileBuffersByPath: repoMocks.readLocalRepoFileBuffersByPath,
  isInternalSkillRepoEntry: repoMocks.isInternalSkillRepoEntry,
}));

vi.mock("../../../src/main/services/skill-installer-utils", () => ({
  getPlatformSkillsDir: utilsMocks.getPlatformSkillsDir,
  getCustomAgentPlatforms: utilsMocks.getCustomAgentPlatforms,
  getConfiguredBuiltinAgentPlatformIds:
    utilsMocks.getConfiguredBuiltinAgentPlatformIds,
  validateMCPConfig: utilsMocks.validateMCPConfig,
}));

vi.mock("../../../src/main/services/cherry-studio-skill-platform", () => ({
  getCherryStudioSkillStatus: cherryStudioMocks.getCherryStudioSkillStatus,
  installCherryStudioSkill: cherryStudioMocks.installCherryStudioSkill,
  isCherryStudioPlatform: cherryStudioMocks.isCherryStudioPlatform,
  uninstallCherryStudioSkill: cherryStudioMocks.uninstallCherryStudioSkill,
  resolveCherryStudioSkillTargetDir:
    cherryStudioMocks.resolveCherryStudioSkillTargetDir,
}));

import {
  getSupportedPlatforms,
  getSkillMdInstallStatusForSkill,
  getSkillMdInstallStatusDetailsForSkill,
  prefetchPlatformActivationStates,
  installSkillMd,
  installSkillMdForSkill,
  installSkillMdSymlink,
  installSkillMdSymlinkForSkill,
  uninstallSkillMdForSkill,
} from "../../../src/main/services/skill-installer-platform";

describe("skill-installer-platform symlink install", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    utilsMocks.getCustomAgentPlatforms.mockReturnValue([]);
    utilsMocks.getConfiguredBuiltinAgentPlatformIds.mockReturnValue([]);
    utilsMocks.getPlatformSkillsDir.mockReturnValue("/platform/skills");
    fsMocks.lstat.mockRejectedValue(
      Object.assign(new Error("missing"), { code: "ENOENT" }),
    );
    fsMocks.mkdir.mockResolvedValue(undefined);
    fsMocks.cp.mockResolvedValue(undefined);
    fsMocks.readFile.mockResolvedValue("{}");
    fsMocks.writeFile.mockResolvedValue(undefined);
    fsMocks.rm.mockResolvedValue(undefined);
    fsMocks.symlink.mockResolvedValue(undefined);
    fsMocks.realpath.mockImplementation(async (targetPath: string) =>
      targetPath === "/prompthub/skills/linked-demo"
        ? "/external/skills/linked-demo"
        : targetPath,
    );
  });

  it("copies the managed skill directory into the platform directory", async () => {
    await installSkillMd("demo-skill", "# skill", "claude");

    expect(repoMocks.saveContentToLocalRepo).toHaveBeenCalledWith(
      "demo-skill",
      "# skill",
    );
    expect(fsMocks.cp).toHaveBeenCalledWith(
      expect.anything(),
      "/platform/skills/demo-skill",
      expect.objectContaining({
        recursive: true,
        filter: expect.any(Function),
      }),
    );
  });

  it("dereferences a root symlink source when copy-installing to a platform", async () => {
    await installSkillMd(
      "linked-demo",
      "# skill",
      "claude",
      "/prompthub/skills/linked-demo",
    );

    expect(fsMocks.symlink).not.toHaveBeenCalled();
    expect(fsMocks.cp).toHaveBeenCalledWith(
      "/external/skills/linked-demo",
      "/platform/skills/linked-demo",
      expect.objectContaining({
        recursive: true,
        filter: expect.any(Function),
      }),
    );
  });

  it("registers Cherry Studio installs through its database-backed adapter", async () => {
    await installSkillMd(
      "demo-skill",
      "# skill",
      "cherry-studio",
      "/prompthub/skills/demo-skill",
    );

    expect(cherryStudioMocks.installCherryStudioSkill).toHaveBeenCalledWith(
      expect.objectContaining({ id: "cherry-studio" }),
      "demo-skill",
      "/prompthub/skills/demo-skill",
    );
    expect(fsMocks.cp).not.toHaveBeenCalled();
  });

  it("includes enabled custom agents in supported platforms", () => {
    utilsMocks.getCustomAgentPlatforms.mockReturnValue([
      {
        id: "custom-agent-1",
        name: "Team Agents",
        icon: "Bot",
        rootDir: {
          darwin: "~/.agents",
          win32: "~/.agents",
          linux: "~/.agents",
        },
        skillsRelativePath: "skills",
        isCustom: true,
      },
    ]);

    expect(
      getSupportedPlatforms().some(
        (platform) => platform.id === "custom-agent-1",
      ),
    ).toBe(true);
  });

  it("marks built-in platforms with user overrides as configured targets", () => {
    utilsMocks.getConfiguredBuiltinAgentPlatformIds.mockReturnValue(["claude"]);

    const claude = getSupportedPlatforms().find(
      (platform) => platform.id === "claude",
    );

    expect(claude?.isConfigured).toBe(true);
  });

  it("allows symlink installs for custom agents", async () => {
    utilsMocks.getCustomAgentPlatforms.mockReturnValue([
      {
        id: "custom-agent-1",
        name: "Team Agents",
        icon: "Bot",
        rootDir: {
          darwin: "~/.agents",
          win32: "~/.agents",
          linux: "~/.agents",
        },
        skillsRelativePath: "skills",
        isCustom: true,
      },
    ]);

    const result = await installSkillMdSymlink(
      "demo-skill",
      "# skill",
      "custom-agent-1",
    );

    expect(result).toEqual({
      requestedMode: "symlink",
      effectiveMode: "symlink",
    });
  });

  it("installs Cherry Studio symlink requests as copies and reports the fallback", async () => {
    const result = await installSkillMdSymlink(
      "demo-skill",
      "# skill",
      "cherry-studio",
      "/prompthub/skills/demo-skill",
    );

    expect(cherryStudioMocks.installCherryStudioSkill).toHaveBeenCalledWith(
      expect.objectContaining({ id: "cherry-studio" }),
      "demo-skill",
      "/prompthub/skills/demo-skill",
    );
    expect(fsMocks.symlink).not.toHaveBeenCalled();
    expect(result).toEqual({
      requestedMode: "symlink",
      effectiveMode: "copy",
      fallbackReason:
        "Cherry Studio deletes symlinks from its managed skill library during reconcile",
    });
  });

  it("falls back to copy install when symlink creation returns EPERM", async () => {
    linkAtomicSpy.mockRejectedValueOnce(
      Object.assign(new Error("operation not permitted"), { code: "EPERM" }),
    );

    const result = await installSkillMdSymlink(
      "demo-skill",
      "# skill",
      "claude",
    );

    expect(linkAtomicSpy).toHaveBeenCalledTimes(1);
    expect(fsMocks.symlink).not.toHaveBeenCalled();
    expect(fsMocks.cp).toHaveBeenCalledWith(
      "/prompthub/skills/demo-skill",
      "/platform/skills/demo-skill",
      expect.objectContaining({
        recursive: true,
        filter: expect.any(Function),
      }),
    );
    expect(result).toEqual({
      requestedMode: "symlink",
      effectiveMode: "copy",
      fallbackReason: "EPERM: operation not permitted",
    });
  });

  it("symlinks the whole skill directory into the platform directory", async () => {
    const result = await installSkillMdSymlink(
      "demo-skill",
      "# skill",
      "claude",
    );

    expect(fsMocks.mkdir).toHaveBeenCalledWith("/prompthub/skills/demo-skill", {
      recursive: true,
    });
    expect(fsMocks.mkdir).toHaveBeenCalledWith("/platform/skills", {
      recursive: true,
    });
    expect(linkAtomicSpy).toHaveBeenCalledWith(
      "/prompthub/skills/demo-skill",
      "/platform/skills/demo-skill",
      { replaceRealDirectory: true },
    );
    expect(result).toEqual({
      requestedMode: "symlink",
      effectiveMode: "symlink",
    });
  });

  it("falls back to copy install for UNKNOWN errors (Windows without Developer Mode)", async () => {
    // Node can surface Windows symlink permission failures as code "UNKNOWN"
    // (not just "EPERM"). Before #93 this escaped the fallback and threw all
    // the way up to the renderer, where the error was silently console.errored
    // and the user saw no install and no explanation.
    linkAtomicSpy.mockRejectedValueOnce(
      Object.assign(new Error("unknown symlink failure"), { code: "UNKNOWN" }),
    );

    const result = await installSkillMdSymlink(
      "demo-skill",
      "# skill",
      "claude",
    );

    expect(fsMocks.cp).toHaveBeenCalledWith(
      "/prompthub/skills/demo-skill",
      "/platform/skills/demo-skill",
      expect.objectContaining({
        recursive: true,
        filter: expect.any(Function),
      }),
    );
    expect(result).toEqual({
      requestedMode: "symlink",
      effectiveMode: "copy",
      fallbackReason: "UNKNOWN: unknown symlink failure",
    });
  });

  it("rethrows with an actionable error message when no fallback applies", async () => {
    const rootCause = Object.assign(new Error("disk is full"), {
      code: "ENOSPC",
    });
    linkAtomicSpy.mockRejectedValueOnce(rootCause);

    await expect(
      installSkillMdSymlink("demo-skill", "# skill", "claude"),
    ).rejects.toThrowError(/Symlink install failed for "demo-skill"/);
  });

  it("installs same-name variants into the shared logical platform directory", async () => {
    internalMocks.fileExists.mockResolvedValue(true);

    await installSkillMdForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      "# writer a",
      "claude",
      "/prompthub/skills/skill-a",
      ["writer"],
    );

    expect(fsMocks.cp).toHaveBeenCalledWith(
      "/prompthub/skills/skill-a",
      "/platform/skills/writer",
      expect.objectContaining({
        recursive: true,
        filter: expect.any(Function),
      }),
    );
    expect(fsMocks.writeFile).toHaveBeenCalledWith(
      "/platform/skills/.prompthub-platform-activations.json",
      expect.stringContaining('"writer"'),
      "utf-8",
    );
  });

  it("records activation state for symlink installs so UI reads installed status", async () => {
    await installSkillMdSymlinkForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      "# writer a",
      "claude",
      "/prompthub/skills/skill-a",
      ["writer"],
    );

    expect(linkAtomicSpy).toHaveBeenCalledWith(
      "/prompthub/skills/skill-a",
      "/platform/skills/writer",
      { replaceRealDirectory: true },
    );
    expect(fsMocks.writeFile).toHaveBeenCalledWith(
      "/platform/skills/.prompthub-platform-activations.json",
      expect.stringContaining('"writer"'),
      "utf-8",
    );
  });

  it("checks install status using logical platform directory plus activation state", async () => {
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      if (target === "/platform/skills/writer/SKILL.md") {
        return true;
      }
      if (target === "/platform/skills/.prompthub-platform-activations.json") {
        return true;
      }
      return false;
    });
    fsMocks.readFile = vi.fn(async (target: string) => {
      if (target === "/platform/skills/.prompthub-platform-activations.json") {
        return JSON.stringify({
          writer: {
            skillId: "skill-a",
            skillName: "writer",
          },
        });
      }
      return "# Writer\n";
    }) as any;

    const status = await getSkillMdInstallStatusForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      ["writer"],
    );

    const { "agent-skills-global": sharedStatus, ...platformStatus } = status;
    expect(Object.values(platformStatus).every(Boolean)).toBe(true);
    expect(sharedStatus).toBe(false);
  });

  it("does not report same-name inactive variants as installed", async () => {
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      if (target === "/platform/skills/writer/SKILL.md") {
        return true;
      }
      if (target === "/platform/skills/.prompthub-platform-activations.json") {
        return true;
      }
      return false;
    });
    fsMocks.readFile = vi.fn(async (target: string) => {
      if (target === "/platform/skills/.prompthub-platform-activations.json") {
        return JSON.stringify({
          writer: {
            skillId: "skill-a",
            skillName: "writer",
          },
        });
      }
      return "# Writer\n";
    }) as any;

    const activeStatus = await getSkillMdInstallStatusForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      ["writer"],
    );
    const inactiveStatus = await getSkillMdInstallStatusForSkill(
      { id: "skill-b", name: "writer", source_id: "source-b" },
      ["writer"],
    );
    const inactiveDetails = await getSkillMdInstallStatusDetailsForSkill(
      { id: "skill-b", name: "writer", source_id: "source-b" },
      ["writer"],
    );

    const {
      "agent-skills-global": activeSharedStatus,
      ...activePlatformStatus
    } = activeStatus;
    expect(Object.values(activePlatformStatus).every(Boolean)).toBe(true);
    expect(activeSharedStatus).toBe(false);
    expect(Object.values(inactiveStatus).some(Boolean)).toBe(false);
    expect(
      Object.values(inactiveDetails).some((entry) => entry.installed),
    ).toBe(false);
  });

  it("reports whether active platform installs are copies or symlinks", async () => {
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      return (
        target.endsWith("/.prompthub-platform-activations.json") ||
        target.endsWith("/SKILL.md")
      );
    });
    fsMocks.readFile = vi.fn(async () =>
      JSON.stringify({
        writer: {
          skillId: "skill-a",
          skillName: "writer",
        },
      }),
    ) as any;
    utilsMocks.getPlatformSkillsDir.mockImplementation(
      (platform) => `/platform/${platform.id}/skills`,
    );
    fsMocks.lstat.mockImplementation(async (target: string) => {
      if (target.includes("/claude/")) {
        return {
          isSymbolicLink: () => true,
          isDirectory: () => false,
          isFile: () => false,
        };
      }
      return {
        isSymbolicLink: () => false,
        isDirectory: () => true,
        isFile: () => false,
      };
    });

    const status = await getSkillMdInstallStatusDetailsForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      ["writer"],
    );

    expect(status.claude).toEqual({ installed: true, mode: "symlink" });
    expect(
      Object.values(status).some(
        (entry) => entry.installed && entry.mode === "copy",
      ),
    ).toBe(true);
  });

  it("reports Cherry Studio platform installs as symlinks when the registered folder is a link", async () => {
    const cherrySkillsDir =
      "/Users/demo/Library/Application Support/CherryStudio/Data/Skills";
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      return target.endsWith(".prompthub-platform-activations.json");
    });
    fsMocks.readFile = vi.fn(async () =>
      JSON.stringify({
        writer: {
          skillId: "skill-a",
          skillName: "writer",
        },
      }),
    ) as any;
    utilsMocks.getPlatformSkillsDir.mockImplementation((platform) =>
      platform.id === "cherry-studio"
        ? cherrySkillsDir
        : `/platform/${platform.id}/skills`,
    );
    cherryStudioMocks.getCherryStudioSkillStatus.mockImplementation(
      async (_platform, skillName: string) => skillName === "writer",
    );
    fsMocks.lstat.mockImplementation(async (target: string) => ({
      isSymbolicLink: () => target === `${cherrySkillsDir}/writer`,
      isDirectory: () => target !== `${cherrySkillsDir}/writer`,
      isFile: () => false,
    }));

    const status = await getSkillMdInstallStatusDetailsForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      ["writer"],
    );

    expect(status["cherry-studio"]).toEqual({
      installed: true,
      mode: "symlink",
    });
  });

  it("reports an agent-imported Cherry Studio skill as installed from its source path without activation state", async () => {
    const cherrySkillsDir =
      "/Users/demo/Library/Application Support/CherryStudio/Data/Skills";
    utilsMocks.getPlatformSkillsDir.mockImplementation((platform) =>
      platform.id === "cherry-studio"
        ? cherrySkillsDir
        : `/platform/${platform.id}/skills`,
    );
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      return !target.endsWith(".prompthub-platform-activations.json");
    });
    cherryStudioMocks.getCherryStudioSkillStatus.mockImplementation(
      async (_platform, skillName: string) => skillName === "skill-creator",
    );

    const status = await getSkillMdInstallStatusDetailsForSkill(
      {
        id: "prompt-skill",
        name: "Skill Creator",
        source_id: "agent-import",
        source_url: `${cherrySkillsDir}/skill-creator`,
        local_repo_path: "/prompthub/skills/skill-creator",
      },
      ["Skill Creator"],
    );

    expect(status["cherry-studio"]).toEqual({
      installed: true,
      mode: "copy",
    });
  });

  it("uninstalls a symlinked platform entry and clears activation", async () => {
    internalMocks.fileExists.mockResolvedValue(true);
    fsMocks.readFile.mockImplementation(async () =>
      JSON.stringify({
        writer: {
          skillId: "skill-a",
          skillName: "writer",
        },
      }),
    );
    // Target is a symlink: conservative removal unlinks it and keeps the
    // library directory behind it.
    // 目标是软链：保守移除只 unlink，链接背后的库目录保留。
    fsMocks.lstat.mockResolvedValue({
      isSymbolicLink: () => true,
      isDirectory: () => false,
      isFile: () => false,
    } as any);

    await uninstallSkillMdForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      "claude",
      ["writer"],
    );

    expect(fsMocks.unlink).toHaveBeenCalledWith("/platform/skills/writer");
    expect(fsMocks.rm).not.toHaveBeenCalledWith("/platform/skills/writer", {
      recursive: true,
      force: true,
    });
    expect(fsMocks.writeFile).toHaveBeenCalledWith(
      "/platform/skills/.prompthub-platform-activations.json",
      expect.not.stringContaining('"writer"'),
      "utf-8",
    );
  });

  it("propagates Cherry Studio built-in uninstall rejection without clearing activation or deleting files", async () => {
    const builtinError = new Error(
      "Cannot uninstall Cherry Studio built-in skill",
    );
    cherryStudioMocks.uninstallCherryStudioSkill.mockRejectedValueOnce(
      builtinError,
    );

    await expect(
      uninstallSkillMdForSkill(
        {
          id: "skill-built-in",
          name: "find-skills",
          source_id: "agent-import",
        },
        "cherry-studio",
        ["find-skills"],
      ),
    ).rejects.toThrow(/built-in skill/);

    expect(cherryStudioMocks.uninstallCherryStudioSkill).toHaveBeenCalledWith(
      expect.objectContaining({ id: "cherry-studio" }),
      "find-skills",
    );
    expect(fsMocks.rm).not.toHaveBeenCalled();
    expect(fsMocks.writeFile).not.toHaveBeenCalled();
  });

  it("removes an unmodified copy target while keeping the AgentsHub source", async () => {
    internalMocks.fileExists.mockResolvedValue(true);
    fsMocks.readFile.mockImplementation(async () =>
      JSON.stringify({
        writer: {
          skillId: "skill-a",
          skillName: "writer",
        },
      }),
    );
    // Both sides fingerprint identically (mock returns [] for each) →
    // unmodified-copy is removable; the source directory is never touched.
    // 两侧指纹一致（mock 对两侧都返回 []）→ unmodified-copy 可删；源目录
    // 绝不触碰。
    fsMocks.lstat.mockResolvedValue({
      isSymbolicLink: () => false,
      isDirectory: () => true,
      isFile: () => false,
    } as any);

    await uninstallSkillMdForSkill(
      { id: "skill-a", name: "writer", source_id: "source-a" },
      "claude",
      ["writer"],
      "/prompthub/skills/writer",
    );

    expect(fsMocks.rm).toHaveBeenCalledTimes(1);
    expect(fsMocks.rm).toHaveBeenCalledWith("/platform/skills/writer", {
      recursive: true,
      force: true,
    });
    expect(fsMocks.rm).not.toHaveBeenCalledWith(
      "/prompthub/skills/skill-a",
      expect.anything(),
    );
    expect(fsMocks.rm).not.toHaveBeenCalledWith(
      "/prompthub/skills/writer",
      expect.anything(),
    );
  });
});

describe("skill-installer-platform batch activation-state reuse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    utilsMocks.getCustomAgentPlatforms.mockReturnValue([]);
    utilsMocks.getConfiguredBuiltinAgentPlatformIds.mockReturnValue([]);
    utilsMocks.getPlatformSkillsDir.mockReturnValue("/platform/skills");
    fsMocks.lstat.mockRejectedValue(
      Object.assign(new Error("missing"), { code: "ENOENT" }),
    );
    fsMocks.mkdir.mockResolvedValue(undefined);
  });

  const STATE_PATH = "/platform/skills/.prompthub-platform-activations.json";

  function countStateReads(): number {
    return fsMocks.readFile.mock.calls.filter(
      (call: unknown[]) => call[0] === STATE_PATH,
    ).length;
  }

  it("reads each platform activation state once per prefetch and reuses it for every skill", async () => {
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      if (target === "/platform/skills/writer/SKILL.md") return true;
      if (target === STATE_PATH) return true;
      return false;
    });
    fsMocks.readFile.mockImplementation(async (target: string) => {
      if (target === STATE_PATH) {
        return JSON.stringify({
          writer: { skillId: "skill-a", skillName: "writer" },
        });
      }
      return "# Writer\n";
    });

    const states = await prefetchPlatformActivationStates();
    const readsAfterPrefetch = countStateReads();
    expect(readsAfterPrefetch).toBeGreaterThan(0);

    // A whole batch of skills must not trigger a single additional read.
    for (const id of ["skill-a", "skill-b", "skill-c"]) {
      await getSkillMdInstallStatusForSkill(
        { id, name: "writer", source_id: id },
        ["writer"],
        states,
      );
    }
    expect(countStateReads()).toBe(readsAfterPrefetch);

    // A direct call without the prefetched map still reads fresh state.
    await getSkillMdInstallStatusForSkill(
      { id: "skill-a", name: "writer", source_id: "skill-a" },
      ["writer"],
    );
    expect(countStateReads()).toBeGreaterThan(readsAfterPrefetch);
  });

  it("returns identical status with and without the prefetched map", async () => {
    internalMocks.fileExists.mockImplementation(async (target: string) => {
      if (target === "/platform/skills/writer/SKILL.md") return true;
      if (target === STATE_PATH) return true;
      return false;
    });
    fsMocks.readFile.mockImplementation(async (target: string) => {
      if (target === STATE_PATH) {
        return JSON.stringify({
          writer: { skillId: "skill-a", skillName: "writer" },
        });
      }
      return "# Writer\n";
    });

    const skill = { id: "skill-a", name: "writer", source_id: "source-a" };
    const withMap = await getSkillMdInstallStatusForSkill(
      skill,
      ["writer"],
      await prefetchPlatformActivationStates(),
    );
    const withoutMap = await getSkillMdInstallStatusForSkill(skill, ["writer"]);
    expect(withMap).toEqual(withoutMap);
  });
});

