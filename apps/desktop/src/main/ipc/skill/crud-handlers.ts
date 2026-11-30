import { ipcMain } from "electron";
import { zipSync } from "fflate";
import { IPC_CHANNELS } from "@agentshub/shared/constants";
import { installToSkillLibrary } from "@agentshub/core";
import { isLibraryInstallSupported } from "../../services/skill-library-install-service";
import { getSkillLibraryDb } from "../../services/skill-library-resolve";
import { SkillLibraryDB } from "@agentshub/db";
import { SkillInstaller } from "../../services/skill-installer";
import { isInternalSkillRepoEntry } from "../../services/skill-installer-repo";
import { ensureLocalRepoPath } from "./shared";
import {
  hasMetadataChanges,
  syncFrontmatterToRepo,
} from "../../services/skill-repo-sync";
import type {
  CreateSkillParams,
  SkillDeleteOptions,
  SkillSafetyScanInput,
  UpdateSkillParams,
} from "@agentshub/shared/types";
import { parseGitRepo } from "@agentshub/shared/utils/git-repo";
import type { SkillIPCContext } from "./shared";
import { readCurrentFilesSnapshot } from "./shared";

export function registerSkillCrudHandlers({ db }: SkillIPCContext): void {
  ipcMain.handle(
    IPC_CHANNELS.SKILL_CREATE,
    async (
      _,
      data: CreateSkillParams,
      options?: { skipInitialVersion?: boolean; overwriteExisting?: boolean },
    ) => {
      if (
        !data ||
        !data.name ||
        typeof data.name !== "string" ||
        data.name.trim().length === 0
      ) {
        throw new Error("skill:create requires a non-empty name field");
      }

      if (
        data.source_url &&
        parseGitRepo(data.source_url) &&
        !data.content &&
        !data.instructions
      ) {
        throw new Error(
          "Remote Skill packages must use skill:runPackageOperation so staging and safety review cannot be bypassed",
        );
      }

      // Strip overwriteExisting from IPC — only internal callers (e2e
      // seeding) should be able to silently overwrite existing skills.
      // Renderer-initiated creates must go through the normal
      // duplicate-name check in SkillDB.create().
      const safeOptions = options
        ? { skipInitialVersion: options.skipInitialVersion }
        : undefined;

      // Library mode: create means "materialize <root>/<name>/SKILL.md and
      // git init"; the index row is refreshed from disk afterwards.
      // 库模式：创建即物化 <根>/<名>/SKILL.md 并 git init；索引行随后从
      // 磁盘刷新。
      const libraryDbHandle = getSkillLibraryDb();
      if (libraryDbHandle && isLibraryInstallSupported(libraryDbHandle)) {
        const content =
          data.content || data.instructions || `---\nname: ${data.name}\n---\n`;
        const result = await installToSkillLibrary(
          { db: libraryDbHandle, libraryDb: new SkillLibraryDB(libraryDbHandle) },
          {
            newSkill: { name: data.name, content },
          },
        );
        if (result.status === "target-conflict") {
          throw new Error(
            `A directory named "${result.repoName}" already exists in the skill library`,
          );
        }
        const row = libraryDbHandle
          .prepare(
            "SELECT id FROM skills WHERE library_root_id = ? AND library_path = ?",
          )
          .get(result.rootId, result.repoName) as { id: string } | undefined;
        const created = row ? db.getById(row.id) : null;
        if (created) return created;
      }

      return db.create(data, safeOptions);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILL_GET, async (_, id: string) => {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new Error("skill:get requires a non-empty id");
    }
    return db.getById(id);
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_GET_ALL, async () => db.getAll());

  ipcMain.handle(
    IPC_CHANNELS.SKILL_UPDATE,
    async (_, id: string, data: UpdateSkillParams) => {
      if (typeof id !== "string" || id.trim().length === 0) {
        throw new Error("skill:update requires a non-empty id");
      }
      if (!data || typeof data !== "object") {
        throw new Error("skill:update requires a non-null data object");
      }

      const existingSkill = db.getById(id);
      if (!existingSkill) {
        return null;
      }

      const nextName =
        typeof data.name === "string" ? data.name.trim() : undefined;
      const isRenaming =
        typeof nextName === "string" && nextName !== existingSkill.name;
      const nextData: UpdateSkillParams = { ...data };
      let deployedPlatforms: string[] = [];

      if (isRenaming && nextName) {
        try {
          const platformStatus =
            await SkillInstaller.getSkillMdInstallStatusForSkill(
              existingSkill,
              [existingSkill.name],
            );
          deployedPlatforms = Object.entries(platformStatus)
            .filter(([, installed]) => installed)
            .map(([platformId]) => platformId);
        } catch (error) {
          console.warn(
            `Failed to inspect deployed status before renaming "${existingSkill.name}":`,
            error,
          );
        }

        const migratedRepoPath = await SkillInstaller.renameManagedLocalRepo(
          existingSkill.name,
          nextName,
          existingSkill.local_repo_path,
        );
        if (migratedRepoPath !== existingSkill.local_repo_path) {
          nextData.local_repo_path = migratedRepoPath ?? undefined;
        }
        nextData.name = nextName;
      }

      if (data.instructions !== undefined || data.content !== undefined) {
        const filesSnapshot = await readCurrentFilesSnapshot(db, id);
        db.createVersion(
          id,
          "Before updating SKILL.md",
          filesSnapshot,
          existingSkill,
        );
      }

      const updatedSkill = db.update(id, nextData);

      // When metadata-only fields changed (no instructions/content update),
      // sync the frontmatter back to SKILL.md so that `syncSkillFromRepo`
      // does not revert the edit with stale file data.
      if (
        updatedSkill &&
        hasMetadataChanges(data) &&
        data.instructions === undefined &&
        data.content === undefined
      ) {
        try {
          const repoPath = await ensureLocalRepoPath(db, id);
          await syncFrontmatterToRepo(updatedSkill, repoPath);
        } catch (err) {
          console.warn(
            `Failed to sync frontmatter to SKILL.md for "${updatedSkill.name}":`,
            err,
          );
        }
      }

      if (
        updatedSkill &&
        isRenaming &&
        nextName &&
        deployedPlatforms.length > 0
      ) {
        const nextContent =
          updatedSkill.instructions ??
          updatedSkill.content ??
          existingSkill.instructions ??
          existingSkill.content ??
          "";

        await Promise.allSettled(
          deployedPlatforms.map(async (platformId) => {
            if (nextContent.trim()) {
              await SkillInstaller.installSkillMdForSkill(
                {
                  id: updatedSkill.id,
                  name: nextName,
                  source_id: updatedSkill.source_id,
                },
                nextContent,
                platformId,
                updatedSkill.local_repo_path ?? undefined,
                [existingSkill.name, nextName],
              );
            }
            await SkillInstaller.uninstallSkillMdForSkill(
              existingSkill,
              platformId,
              [existingSkill.name, nextName],
            );
          }),
        );
      }

      return updatedSkill;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_DELETE,
    async (_, id: string, options?: SkillDeleteOptions) => {
      if (typeof id !== "string" || id.trim().length === 0) {
        throw new Error("skill:delete requires a non-empty id");
      }
      if (
        options !== undefined &&
        (!options || typeof options !== "object" || Array.isArray(options))
      ) {
        throw new Error("skill:delete options must be an object");
      }

      const skill = db.getById(id);
      if (skill?.name) {
        // Only uninstall SKILL.md from platforms, do NOT delete the source directory.
        // Deletion from AgentsHub should only clean AgentsHub-managed files, never the original external source.
        try {
          const platforms = SkillInstaller.getSupportedPlatforms();
          const installDetails =
            await SkillInstaller.getSkillMdInstallStatusDetailsForSkill(skill, [
              skill.name,
            ]);
          const shouldRemoveCopyInstallations =
            options?.removeCopyInstallations ?? true;
          await Promise.allSettled(
            platforms
              .filter((platform) => {
                const installStatus = installDetails[platform.id];
                if (!installStatus?.installed) {
                  return false;
                }
                if (installStatus.mode === "symlink") {
                  return true;
                }
                return shouldRemoveCopyInstallations;
              })
              .map((platform) =>
                SkillInstaller.uninstallSkillMdForSkill(skill, platform.id, [
                  skill.name,
                ]),
              ),
          );
        } catch (error) {
          console.warn(
            `Failed to uninstall SKILL.md for skill "${skill.name}":`,
            error,
          );
        }

        try {
          const managedContainerPath =
            await SkillInstaller.getManagedContainerPathForSkill(skill);
          // AgentsHub owns managed containers; linked external sources stay untouched.
          if (await SkillInstaller.isManagedRepoPath(managedContainerPath)) {
            await SkillInstaller.deleteManagedVariantContainer(skill);
          }
        } catch (error) {
          console.warn(
            `Failed to delete managed repo container for skill "${skill.name}":`,
            error,
          );
        }
      }

      return db.delete(id);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILL_SCAN_LOCAL, async () =>
    SkillInstaller.scanLocal(db),
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILL_SCAN_LOCAL_PREVIEW,
    async (
      _,
      customPaths?: string[],
      aiConfig?: SkillSafetyScanInput["aiConfig"],
    ) => {
      if (customPaths !== undefined && !Array.isArray(customPaths)) {
        throw new Error(
          "skill:scanLocalPreview expects customPaths to be an array",
        );
      }
      return SkillInstaller.scanLocalPreview(customPaths, db, aiConfig);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILL_EXPORT, async (_, id: string, format) => {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new Error("skill:export requires a non-empty id");
    }
    if (format !== "skillmd" && format !== "json") {
      throw new Error("skill:export format must be 'skillmd' or 'json'");
    }
    const skill = db.getById(id);
    if (!skill) throw new Error("Skill not found");
    return format === "skillmd"
      ? SkillInstaller.exportAsSkillMd(skill)
      : SkillInstaller.exportAsJson(skill);
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_EXPORT_ZIP, async (_, id: string) => {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new Error("skill:exportZip requires a non-empty id");
    }

    const skill = db.getById(id);
    if (!skill) {
      throw new Error("Skill not found");
    }

    const repoPath = await ensureLocalRepoPath(db, id);
    if (!repoPath) {
      throw new Error(`Unable to resolve local repo for skill: ${id}`);
    }

    const fileEntries =
      await SkillInstaller.readLocalRepoFileBuffersByPath(repoPath);

    if (fileEntries.length === 0) {
      throw new Error(`Skill repo is empty: ${skill.name}`);
    }

    const zipFiles: Record<string, Uint8Array> = {};

    for (const file of fileEntries) {
      if (isInternalSkillRepoEntry(file.path)) {
        continue;
      }
      zipFiles[file.path.replace(/\\/g, "/")] = file.data;
    }

    const zipped = zipSync(zipFiles, { level: 1 });

    return {
      fileName: `${skill.name}.zip`,
      base64: Buffer.from(zipped).toString("base64"),
    };
  });

  ipcMain.handle(IPC_CHANNELS.SKILL_IMPORT, async (_, jsonContent: string) => {
    if (typeof jsonContent !== "string" || jsonContent.trim().length === 0) {
      throw new Error("skill:import requires a non-empty JSON content string");
    }
    const id = await SkillInstaller.importFromJson(jsonContent, db);
    return db.getById(id);
  });
}
