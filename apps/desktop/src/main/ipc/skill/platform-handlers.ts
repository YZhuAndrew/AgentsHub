import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@agentshub/shared/constants";
import type {
  RegistrySkill,
  SkillSafetyScanInput,
  SkillSafetyReport,
} from "@agentshub/shared/types";
import { SkillInstaller } from "../../services/skill-installer";
import { parseInstallOverwriteOptions } from "../../services/skill-deploy-target-guard";
import { getPlatformRootDir } from "../../services/skill-installer-utils";
import { scanSkillSafety } from "../../services/skill-safety-scan";
import type { SkillIPCContext } from "./shared";
import {
  createSkillProgressSender,
  ensureLocalRepoPathBySkillId,
} from "./shared";

const SUPPORTED_MCP_PLATFORMS = new Set(["claude", "cursor"]);

export function registerSkillPlatformHandlers(context: SkillIPCContext): void {
  const { db } = context;

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SCAN_SAFETY,
    async (_, input: SkillSafetyScanInput) => {
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new Error("skill:scanSafety requires an input object");
      }
      return scanSkillSafety(input);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SAVE_SAFETY_REPORT,
    async (_, skillId: string, report: SkillSafetyReport) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error("skill:saveSafetyReport requires a non-empty skillId");
      }
      if (!report || typeof report !== "object" || Array.isArray(report)) {
        throw new Error("skill:saveSafetyReport requires a report object");
      }
      return db.update(skillId, { safetyReport: report });
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_INSTALL_TO_PLATFORM,
    async (
      _,
      platform: "claude" | "cursor",
      name: string,
      mcpConfig: unknown,
    ) => {
      if (
        typeof platform !== "string" ||
        !SUPPORTED_MCP_PLATFORMS.has(platform)
      ) {
        throw new Error(
          "skill:installToPlatform requires platform to be claude or cursor",
        );
      }
      if (typeof name !== "string" || name.trim().length === 0) {
        throw new Error("skill:installToPlatform requires a non-empty name");
      }
      if (
        !mcpConfig ||
        typeof mcpConfig !== "object" ||
        Array.isArray(mcpConfig)
      ) {
        throw new Error(
          "skill:installToPlatform requires mcpConfig to be an object",
        );
      }
      return SkillInstaller.installToPlatform(platform, name, mcpConfig);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_UNINSTALL_FROM_PLATFORM,
    async (_, platform: "claude" | "cursor", name: string) => {
      if (
        typeof platform !== "string" ||
        !SUPPORTED_MCP_PLATFORMS.has(platform)
      ) {
        throw new Error(
          "skill:uninstallFromPlatform requires platform to be claude or cursor",
        );
      }
      if (typeof name !== "string" || name.trim().length === 0) {
        throw new Error(
          "skill:uninstallFromPlatform requires a non-empty name",
        );
      }
      return SkillInstaller.uninstallFromPlatform(platform, name);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_GET_PLATFORM_STATUS,
    async (_, name: string) => {
      if (typeof name !== "string" || name.trim().length === 0) {
        throw new Error("skill:getPlatformStatus requires a non-empty name");
      }
      return SkillInstaller.getPlatformStatus(name);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILL_GET_SUPPORTED_PLATFORMS, async () =>
    SkillInstaller.getSupportedPlatforms().map((platform) => ({
      ...platform,
      resolvedRootPath: getPlatformRootDir(platform),
    })),
  );
  ipcMain.handle(IPC_CHANNELS.SKILL_DETECT_PLATFORMS, async () =>
    SkillInstaller.detectInstalledPlatforms(),
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SCAN_PLATFORM_SKILLS,
    async (_, platformId: string) => {
      if (typeof platformId !== "string" || platformId.trim().length === 0) {
        throw new Error(
          "skill:scanPlatformSkills requires a non-empty platformId",
        );
      }
      return SkillInstaller.scanPlatformSkills(platformId);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_UNINSTALL_PLATFORM_SKILL,
    async (_, platformId: string, platformSkillPath: string) => {
      if (typeof platformId !== "string" || platformId.trim().length === 0) {
        throw new Error(
          "skill:uninstallPlatformSkill requires a non-empty platformId",
        );
      }
      if (
        typeof platformSkillPath !== "string" ||
        platformSkillPath.trim().length === 0
      ) {
        throw new Error(
          "skill:uninstallPlatformSkill requires a non-empty platformSkillPath",
        );
      }
      return SkillInstaller.uninstallPlatformSkill(
        platformId,
        platformSkillPath,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_INSTALL_MD,
    async (
      _,
      skillId: string,
      skillMdContent: string,
      platformId: string,
      options: unknown,
    ) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error("skill:installMd requires a non-empty skillId");
      }
      if (typeof skillMdContent !== "string") {
        throw new Error(
          "skill:installMd requires skillMdContent to be a string",
        );
      }
      if (typeof platformId !== "string" || platformId.trim().length === 0) {
        throw new Error("skill:installMd requires a non-empty platformId");
      }
      const overwriteOptions = parseInstallOverwriteOptions(options);
      const skill = db.getById(skillId);
      if (!skill) {
        throw new Error(`Skill not found: ${skillId}`);
      }
      const repoPath = await ensureLocalRepoPathBySkillId(db, skillId);
      return SkillInstaller.installSkillMdForSkill(
        skill,
        skillMdContent,
        platformId,
        repoPath ?? undefined,
        [skill.name],
        overwriteOptions,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_UNINSTALL_MD,
    async (_, skillId: string, platformId: string) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error("skill:uninstallMd requires a non-empty skillId");
      }
      if (typeof platformId !== "string" || platformId.trim().length === 0) {
        throw new Error("skill:uninstallMd requires a non-empty platformId");
      }
      const skill = db.getById(skillId);
      if (!skill) {
        throw new Error(`Skill not found: ${skillId}`);
      }
      return SkillInstaller.uninstallSkillMdForSkill(skill, platformId, [
        skill.name,
      ]);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_GET_MD_INSTALL_STATUS,
    async (_, skillId: string) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error(
          "skill:getMdInstallStatus requires a non-empty skillId",
        );
      }
      const skill = db.getById(skillId);
      if (!skill) {
        throw new Error(`Skill not found: ${skillId}`);
      }
      return SkillInstaller.getSkillMdInstallStatusForSkill(skill, [
        skill.name,
      ]);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_GET_MD_INSTALL_STATUS_BATCH,
    async (_, skillIds: string[]) => {
      if (!Array.isArray(skillIds)) {
        throw new Error(
          "skill:getMdInstallStatusBatch requires skillIds to be an array",
        );
      }
      const results: Record<string, Record<string, boolean>> = {};
      // The activation-state files are the same for every skill in this
      // batch: read each platform once and reuse, instead of N skills × 38
      // platforms identical file reads in the main process.
      // 激活状态文件对整批技能是同一份：每个平台只读一次并复用，避免主进程
      // 出现 N 技能 × 38 平台的重复文件读取。
      const activationStates =
        await SkillInstaller.prefetchPlatformActivationStates();
      await Promise.all(
        skillIds.map(async (skillId) => {
          if (typeof skillId !== "string" || skillId.trim().length === 0)
            return;
          try {
            const skill = db.getById(skillId);
            if (!skill) return;
            results[skillId] =
              await SkillInstaller.getSkillMdInstallStatusForSkill(
                skill,
                [skill.name],
                activationStates,
              );
          } catch {
            // skip failed checks
          }
        }),
      );
      return results;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_GET_MD_INSTALL_STATUS_DETAILS,
    async (_, skillId: string) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error(
          "skill:getMdInstallStatusDetails requires a non-empty skillId",
        );
      }
      const skill = db.getById(skillId);
      if (!skill) {
        throw new Error(`Skill not found: ${skillId}`);
      }
      return SkillInstaller.getSkillMdInstallStatusDetailsForSkill(skill, [
        skill.name,
      ]);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_INSTALL_MD_SYMLINK,
    async (
      _,
      skillId: string,
      skillMdContent: string,
      platformId: string,
      options: unknown,
    ) => {
      if (typeof skillId !== "string" || skillId.trim().length === 0) {
        throw new Error("skill:installMdSymlink requires a non-empty skillId");
      }
      if (typeof skillMdContent !== "string") {
        throw new Error(
          "skill:installMdSymlink requires skillMdContent to be a string",
        );
      }
      if (typeof platformId !== "string" || platformId.trim().length === 0) {
        throw new Error(
          "skill:installMdSymlink requires a non-empty platformId",
        );
      }
      const overwriteOptions = parseInstallOverwriteOptions(options);
      const skill = db.getById(skillId);
      if (!skill) {
        throw new Error(`Skill not found: ${skillId}`);
      }
      const repoPath = await ensureLocalRepoPathBySkillId(db, skillId);
      return SkillInstaller.installSkillMdSymlinkForSkill(
        skill,
        skillMdContent,
        platformId,
        repoPath ?? undefined,
        [skill.name],
        overwriteOptions,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_FETCH_REMOTE_CONTENT,
    async (_, url: string) => {
      if (typeof url !== "string" || url.trim().length === 0) {
        throw new Error("skill:fetchRemoteContent requires a non-empty url");
      }
      // Validate URL protocol (only http/https allowed)
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new Error("skill:fetchRemoteContent received an invalid URL");
      }
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("skill:fetchRemoteContent only allows http/https URLs");
      }
      return await SkillInstaller.fetchRemoteContent(url);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_FETCH_REMOTE_CONTENT_BYTES,
    async (_, url: string) => {
      if (typeof url !== "string" || url.trim().length === 0) {
        throw new Error(
          "skill:fetchRemoteContent:bytes requires a non-empty url",
        );
      }
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new Error(
          "skill:fetchRemoteContent:bytes received an invalid URL",
        );
      }
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error(
          "skill:fetchRemoteContent:bytes only allows http/https URLs",
        );
      }
      return await SkillInstaller.fetchRemoteContentBytes(url);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SCAN_REMOTE_GITHUB,
    async (
      event,
      repoUrl: string,
      registrySkills: RegistrySkill[],
      branch?: string,
      directory?: string,
      requestId?: string,
    ) => {
      if (typeof repoUrl !== "string" || repoUrl.trim().length === 0) {
        throw new Error("skill:scanRemoteGithub requires a non-empty repoUrl");
      }
      if (!Array.isArray(registrySkills)) {
        throw new Error(
          "skill:scanRemoteGithub requires registrySkills to be an array",
        );
      }
      const emit = createSkillProgressSender(
        event,
        IPC_CHANNELS.SKILL_SCAN_REMOTE_PROGRESS,
        "scan",
        typeof requestId === "string" ? requestId : undefined,
      );
      return SkillInstaller.scanRemoteGithub(
        repoUrl,
        registrySkills,
        branch,
        directory,
        emit
          ? (detail) =>
              emit({
                phase: detail.phase,
                message: detail.message,
                clonePercent: detail.clonePercent,
              })
          : undefined,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_LIST_REMOTE_BRANCHES,
    async (_, repoUrl: string) => {
      if (typeof repoUrl !== "string" || repoUrl.trim().length === 0) {
        throw new Error(
          "skill:listRemoteBranches requires a non-empty repoUrl",
        );
      }
      return SkillInstaller.listRemoteBranches(repoUrl);
    },
  );
}
