import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@prompthub/shared/constants";
import { PromptDB } from "../database/prompt";
import { PromptOutputFormatDB, PromptRelationDB } from "../database";
import { FolderDB } from "../database/folder";
import type Database from "../database/sqlite";
import type {
  CreateOutputFormatItemDTO,
  CreatePromptRelationDTO,
  CreatePromptDTO,
  Folder,
  OutputFormatItemQuery,
  OutputFormatItem,
  Prompt,
  PromptRelationQuery,
  PromptRelation,
  PromptVersion,
  RestorePromptGraphInput,
  RestorePromptGraphResult,
  SearchQuery,
  UpdateOutputFormatItemDTO,
  UpdatePromptRelationDTO,
  UpdatePromptDTO,
} from "@prompthub/shared/types";
import {
  syncPromptWorkspaceForPrompts,
  syncPromptWorkspaceFromDatabase,
} from "../services/prompt-workspace";

/**
 * Register Prompt-related IPC handlers
 * 注册 Prompt 相关 IPC 处理器
 */
export function registerPromptIPC(
  db: PromptDB,
  folderDb: FolderDB,
  rawDb: Database.Database,
): void {
  const relationDb = new PromptRelationDB(rawDb);
  const outputFormatDb = new PromptOutputFormatDB(rawDb);
  // Full sync: for library-wide operations (restore, batch migration,
  // explicit resync) and folder mutations handled elsewhere.
  // 全量同步：用于全库级操作（恢复、批量迁移、显式重同步）。
  const syncWorkspace = () => {
    syncPromptWorkspaceFromDatabase(db, folderDb);
  };
  // Targeted sync: prompt-scoped mutations only rewrite drifted files.
  // 定向同步：prompt 级变更只重写漂移文件。
  const syncPrompts = (promptIds: string[]) => {
    syncPromptWorkspaceForPrompts(db, folderDb, promptIds);
  };
  // Relations and output-format items never appear in workspace files;
  // their only side effect is canonical graph publication.
  // relation 与 output-format 不进入任何工作区文件；唯一副作用是 canonical
  // 图发布。
  const publishGraph = () => {
    db.publishCanonicalGraph();
  };

  const sortFoldersForInsert = (folders: Folder[]): Folder[] => {
    const pending = new Map(folders.map((folder) => [folder.id, folder]));
    const ordered: Folder[] = [];
    const emitted = new Set<string>();

    while (pending.size > 0) {
      let progressed = false;

      for (const [id, folder] of pending) {
        if (
          !folder.parentId ||
          emitted.has(folder.parentId) ||
          !pending.has(folder.parentId)
        ) {
          ordered.push(folder);
          emitted.add(id);
          pending.delete(id);
          progressed = true;
        }
      }

      if (progressed) {
        continue;
      }

      const remaining = [...pending.values()].sort((left, right) =>
        left.id.localeCompare(right.id),
      );
      ordered.push(...remaining);
      break;
    }

    return ordered;
  };

  const assertPromptMoveInput = (
    promptId: string,
    newParentId: string | null,
    newOrder: number,
  ) => {
    if (typeof promptId !== "string" || promptId.trim().length === 0) {
      throw new Error("Prompt id is required");
    }
    if (
      newParentId !== null &&
      (typeof newParentId !== "string" || newParentId.trim().length === 0)
    ) {
      throw new Error("Parent prompt id must be null or a non-empty string");
    }
    if (!Number.isFinite(newOrder) || newOrder < 0) {
      throw new Error("Prompt order must be a non-negative number");
    }
  };

  // Create Prompt
  // 创建 Prompt
  ipcMain.handle(
    IPC_CHANNELS.PROMPT_CREATE,
    async (_, data: CreatePromptDTO) => {
      const created = db.create(data);
      // The row is already committed; a workspace-file failure here must not
      // report the whole create as failed (the renderer would drop a saved
      // prompt and invite a duplicate on retry).
      // 行已提交；此处工作区文件同步失败不得让整个创建报失败，否则渲染层会
      // 丢弃已保存的 prompt 并在重试时产生重复。
      try {
        syncPrompts([created.id]);
      } catch (error) {
        console.error(
          `[prompt:create] committed but workspace sync failed for ${created.id}:`,
          error,
        );
      }
      return created;
    },
  );

  // Get single Prompt
  // 获取单个 Prompt
  ipcMain.handle(IPC_CHANNELS.PROMPT_GET, async (_, id: string) => {
    return db.getById(id);
  });

  // Get all Prompts
  // 获取所有 Prompt
  ipcMain.handle(IPC_CHANNELS.PROMPT_GET_ALL, async () => {
    return db.getAll();
  });

  // Get all Prompts as lightweight list summaries (no large text fields)
  // 获取所有 Prompt 的轻量列表投影（不含大文本字段）
  ipcMain.handle(IPC_CHANNELS.PROMPT_GET_ALL_META, async () => {
    return db.getAllMeta();
  });

  ipcMain.handle(IPC_CHANNELS.PROMPT_GET_ALL_TAGS, async () => {
    return db.getAllTags();
  });

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_RENAME_TAG,
    async (_, oldTag: string, newTag: string) => {
      const affectedIds = db.renameTag(oldTag, newTag);
      // Same post-commit rule as prompt:create: the rows are already
      // committed, so a workspace-file failure must not report the rename
      // (or the whole tag) as failed.
      // 与 prompt:create 相同的提交后规则：行已提交，工作区文件失败不得让
      // 改名被上报为失败。
      try {
        syncPrompts(affectedIds);
      } catch (error) {
        console.error(
          `[prompt:renameTag] committed but workspace sync failed (${oldTag} -> ${newTag}):`,
          error,
        );
      }
      return true;
    },
  );

  ipcMain.handle(IPC_CHANNELS.PROMPT_DELETE_TAG, async (_, tag: string) => {
    db.deleteTag(tag);
    syncWorkspace();
    return true;
  });

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_UPDATE,
    async (_, id: string, data: UpdatePromptDTO) => {
      const updated = db.update(id, data);
      if (updated) {
        // The row is already committed; a workspace-file failure here must
        // not report the whole update as failed (the renderer would show a
        // save error for data that was actually persisted).
        // 行已提交；此处工作区文件同步失败不得让整个更新报失败，否则渲染层
        // 会对实际已持久化的数据报「保存出错」。
        try {
          syncPrompts([id]);
        } catch (error) {
          console.error(
            `[prompt:update] committed but workspace sync failed for ${id}:`,
            error,
          );
        }
      }
      return updated;
    },
  );

  // Delete Prompt
  // 删除 Prompt
  ipcMain.handle(IPC_CHANNELS.PROMPT_DELETE, async (_, id: string) => {
    const deleted = db.delete(id);
    if (deleted) {
      syncWorkspace();
    }
    return deleted;
  });

  // Search Prompts
  // 搜索 Prompt
  ipcMain.handle(IPC_CHANNELS.PROMPT_SEARCH, async (_, query: SearchQuery) => {
    return db.search(query);
  });

  // Copy Prompt (after variable replacement)
  // 复制 Prompt（替换变量后）
  ipcMain.handle(
    IPC_CHANNELS.PROMPT_COPY,
    async (_, id: string, variables: Record<string, string>) => {
      const prompt = db.getById(id);
      if (!prompt) return null;

      // Replace variables
      // 替换变量
      let content = prompt.userPrompt;
      for (const [key, value] of Object.entries(variables)) {
        content = content.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), value);
      }

      // Update usage count
      // 更新使用次数
      db.incrementUsage(id);

      return content;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_INSERT_DIRECT,
    async (_, prompt: Prompt) => {
      db.insertPromptDirect(prompt);
      syncPrompts([prompt.id]);
      return true;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_RESTORE_GRAPH,
    async (
      _,
      payload: RestorePromptGraphInput,
    ): Promise<RestorePromptGraphResult> => {
      if (!payload || typeof payload !== "object") {
        throw new Error("Prompt graph restore payload is required");
      }

      const collections = [
        payload.folders,
        payload.prompts,
        payload.versions,
        payload.promptRelations ?? [],
        payload.outputFormatItems ?? [],
      ];
      if (collections.some((collection) => !Array.isArray(collection))) {
        throw new Error("Prompt graph restore collections must be arrays");
      }

      const assertUniqueIds = (
        label: string,
        values: Array<{ id: string }>,
      ) => {
        const ids = new Set<string>();
        for (const value of values) {
          if (
            !value ||
            typeof value.id !== "string" ||
            value.id.trim().length === 0
          ) {
            throw new Error(`${label} contains an invalid id`);
          }
          if (ids.has(value.id)) {
            throw new Error(`${label} contains duplicate id: ${value.id}`);
          }
          ids.add(value.id);
        }
      };

      const promptRelations = payload.promptRelations ?? [];
      const outputFormatItems = payload.outputFormatItems ?? [];
      assertUniqueIds("folders", payload.folders);
      assertUniqueIds("prompts", payload.prompts);
      assertUniqueIds("versions", payload.versions);
      assertUniqueIds("prompt relations", promptRelations);
      assertUniqueIds("output format items", outputFormatItems);

      const promptIds = new Set(payload.prompts.map((prompt) => prompt.id));
      for (const version of payload.versions) {
        if (!promptIds.has(version.promptId)) {
          throw new Error(
            `Prompt version references an unknown prompt: ${version.id}`,
          );
        }
      }
      for (const relation of promptRelations) {
        if (
          relation.sourcePromptId === relation.targetPromptId ||
          !promptIds.has(relation.sourcePromptId) ||
          !promptIds.has(relation.targetPromptId)
        ) {
          throw new Error(
            `Prompt relation has invalid endpoints: ${relation.id}`,
          );
        }
      }
      for (const item of outputFormatItems) {
        if (
          !promptIds.has(item.sourcePromptId) ||
          (item.targetPromptId !== null && !promptIds.has(item.targetPromptId))
        ) {
          throw new Error(
            `Output format item has invalid endpoints: ${item.id}`,
          );
        }
      }

      const restore = rawDb.transaction(() => {
        rawDb.exec("DELETE FROM prompt_output_format_items");
        rawDb.exec("DELETE FROM prompt_relations");
        rawDb.exec("DELETE FROM prompt_versions");
        rawDb.exec("DELETE FROM prompts");
        rawDb.exec("DELETE FROM folders");

        for (const folder of sortFoldersForInsert(payload.folders)) {
          folderDb.insertFolderDirect(folder);
        }
        for (const prompt of payload.prompts) {
          db.insertPromptDirect(prompt);
        }
        for (const version of payload.versions) {
          db.insertVersionDirect(version);
        }
        for (const relation of promptRelations) {
          relationDb.insertRelationDirect(relation);
        }
        for (const item of outputFormatItems) {
          outputFormatDb.insertItemDirect(item);
        }
      });

      restore();
      syncWorkspace();
      return {
        promptCount: payload.prompts.length,
        folderCount: payload.folders.length,
        versionCount: payload.versions.length,
        relationCount: promptRelations.length,
        outputFormatItemCount: outputFormatItems.length,
      };
    },
  );

  /**
   * Atomic batch IDB→SQLite migration.
   * All inserts (folders + prompts + versions) are wrapped in a single SQLite
   * transaction so there are no partial writes. If the target DB already has
   * prompts the call is a safe no-op and returns { imported: false }.
   *
   * 原子批量迁移：将 IndexedDB 数据一次性写入 SQLite（单事务，无部分写入风险）。
   * 若 SQLite 已有数据，直接返回 { imported: false }（防覆盖保护）。
   */
  ipcMain.handle(
    IPC_CHANNELS.PROMPT_MIGRATE_IDB_BATCH,
    async (
      _,
      payload: {
        folders: Folder[];
        prompts: Prompt[];
        versions: PromptVersion[];
      },
    ): Promise<{
      imported: boolean;
      promptCount: number;
      folderCount: number;
      versionCount: number;
    }> => {
      // Input guard: reject null/non-object payloads.
      // 输入保护：拒绝 null 或非对象入参。
      if (!payload || typeof payload !== "object") {
        return {
          imported: false,
          promptCount: 0,
          folderCount: 0,
          versionCount: 0,
        };
      }

      // Guard: if SQLite already has prompts, do not overwrite.
      // 保护：若 SQLite 已有 prompt，不覆盖。
      const existing = db.getAll();
      if (existing.length > 0) {
        return {
          imported: false,
          promptCount: 0,
          folderCount: 0,
          versionCount: 0,
        };
      }

      const { folders = [], prompts = [], versions = [] } = payload;

      if (prompts.length === 0 && folders.length === 0) {
        return {
          imported: false,
          promptCount: 0,
          folderCount: 0,
          versionCount: 0,
        };
      }

      // Wrap all inserts in a single transaction for atomicity.
      // 使用单事务包裹所有插入，确保原子性。
      const migrate = rawDb.transaction(() => {
        for (const folder of sortFoldersForInsert(folders)) {
          folderDb.insertFolderDirect(folder);
        }
        for (const prompt of prompts) {
          db.insertPromptDirect(prompt);
        }
        for (const version of versions) {
          db.insertVersionDirect(version);
        }
      });

      migrate();
      syncWorkspace();

      return {
        imported: true,
        promptCount: prompts.length,
        folderCount: folders.length,
        versionCount: versions.length,
      };
    },
  );

  ipcMain.handle(IPC_CHANNELS.PROMPT_SYNC_WORKSPACE, async () => {
    syncWorkspace();
    return true;
  });

  // Get all versions
  // 获取所有版本
  ipcMain.handle(IPC_CHANNELS.VERSION_GET_ALL, async (_, promptId: string) => {
    return db.getVersions(promptId);
  });

  // Create version
  // 创建版本
  ipcMain.handle(
    IPC_CHANNELS.VERSION_CREATE,
    async (_, promptId: string, note?: string) => {
      const created = db.createVersion(promptId, note);
      syncPrompts([promptId]);
      return created;
    },
  );

  // Rollback version
  // 回滚版本
  ipcMain.handle(
    IPC_CHANNELS.VERSION_ROLLBACK,
    async (_, promptId: string, version: number) => {
      const rolledBack = db.rollback(promptId, version);
      if (rolledBack) {
        syncPrompts([promptId]);
      }
      return rolledBack;
    },
  );

  ipcMain.handle(IPC_CHANNELS.VERSION_DELETE, async (_, versionId: string) => {
    // Locate the owning prompt before deletion; the version row is the only
    // place that carries the promptId.
    // 删除前定位所属 prompt；版本行是唯一携带 promptId 的地方。
    const version = db.getVersionById(versionId);
    const deleted = db.deleteVersion(versionId);
    if (deleted && version) {
      syncPrompts([version.promptId]);
    }
    return deleted;
  });

  ipcMain.handle(
    IPC_CHANNELS.VERSION_INSERT_DIRECT,
    async (_, version: PromptVersion) => {
      db.insertVersionDirect(version);
      syncPrompts([version.promptId]);
      return true;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_MOVE,
    async (
      _,
      promptId: string,
      newParentId: string | null,
      newOrder: number,
    ) => {
      assertPromptMoveInput(promptId, newParentId, newOrder);
      syncPrompts(db.movePrompt(promptId, newParentId, newOrder));
      return true;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_RELATION_CREATE,
    async (_, data: CreatePromptRelationDTO) => {
      const relation = relationDb.create(data);
      publishGraph();
      return relation;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_RELATION_INSERT_DIRECT,
    async (_, relation: PromptRelation) => {
      relationDb.insertRelationDirect(relation);
      publishGraph();
      return true;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_RELATION_LIST,
    async (_, query?: PromptRelationQuery) => {
      return relationDb.list(query);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_RELATION_UPDATE,
    async (_, id: string, data: UpdatePromptRelationDTO) => {
      const relation = relationDb.update(id, data);
      if (relation) {
        publishGraph();
      }
      return relation;
    },
  );

  ipcMain.handle(IPC_CHANNELS.PROMPT_RELATION_DELETE, async (_, id: string) => {
    const deleted = relationDb.delete(id);
    if (deleted) {
      publishGraph();
    }
    return deleted;
  });

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_OUTPUT_FORMAT_CREATE,
    async (_, data: CreateOutputFormatItemDTO) => {
      const item = outputFormatDb.create(data);
      publishGraph();
      return item;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_OUTPUT_FORMAT_INSERT_DIRECT,
    async (_, item: OutputFormatItem) => {
      outputFormatDb.insertItemDirect(item);
      publishGraph();
      return true;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_OUTPUT_FORMAT_LIST,
    async (_, query?: OutputFormatItemQuery) => {
      return outputFormatDb.list(query);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_OUTPUT_FORMAT_UPDATE,
    async (_, id: string, data: UpdateOutputFormatItemDTO) => {
      const item = outputFormatDb.update(id, data);
      if (item) {
        publishGraph();
      }
      return item;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_OUTPUT_FORMAT_DELETE,
    async (_, id: string) => {
      const deleted = outputFormatDb.delete(id);
      if (deleted) {
        publishGraph();
      }
      return deleted;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PROMPT_OUTPUT_FORMAT_REORDER,
    async (_, sourcePromptId: string, itemId: string, newSortOrder: number) => {
      outputFormatDb.reorder(sourcePromptId, itemId, newSortOrder);
      publishGraph();
      return true;
    },
  );
}
