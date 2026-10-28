import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useToast } from "../ui/Toast";

/** Editing state the hook observes to decide auto-reload vs conflict. */
export interface SkillFileExternalEditingState {
  selectedFile: string | null;
  modifiedFiles: Record<string, string>;
}

export interface UseSkillFileExternalEditorOptions {
  /** False for virtual file sources and read-only surfaces. */
  enabled: boolean;
  localPath?: string;
  skillId: string;
  /** Reads the live editing state without resubscribing listeners. */
  getEditingState: () => SkillFileExternalEditingState;
  /** Loads (or force-reloads) one file's content into the editor. */
  loadFileContent: (
    path: string,
    options?: { force?: boolean },
  ) => Promise<void>;
  /** Discards the in-app unsaved edits for one file before a forced reload. */
  discardLocalEdits?: (path: string) => void;
  /** Notifies the host that skill content changed on disk. */
  onSave?: () => void;
}

/**
 * Orchestration for "open in external editor": resolves the absolute file
 * path, starts the main-process watch session on open, auto-reloads the
 * file when the editor saves (surfacing a conflict entry when the in-app
 * editor holds unsaved edits), and stops the session on unmount.
 */
export function useSkillFileExternalEditor(options: UseSkillFileExternalEditorOptions) {
  const {
    enabled,
    localPath,
    skillId,
    getEditingState,
    loadFileContent,
    discardLocalEdits,
    onSave,
  } = options;
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [editorName, setEditorName] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const editingStateRef = useRef(getEditingState());
  editingStateRef.current = getEditingState();
  const relativePathRef = useRef<string | null>(null);
  const watchPathRef = useRef<string | null>(null);

  const resolveFilePath = useCallback(async (): Promise<string | null> => {
    if (!editingStateRef.current.selectedFile) return null;
    try {
      const repoPath = localPath ?? (await window.api.skill.getRepoPath(skillId));
      if (!repoPath) {
        showToast(t("skill.noLocalRepo", "No local repository found"), "error");
        return null;
      }
      return `${repoPath.replace(/\/+$/, "")}/${editingStateRef.current.selectedFile}`;
    } catch (error) {
      console.error("Failed to resolve skill repo path:", error);
      return null;
    }
  }, [localPath, skillId, showToast, t]);

  const handleOpened = useCallback((openedEditorName: string, watchPath: string) => {
    if (watchPathRef.current && watchPathRef.current !== watchPath) {
      void window.api.skill.stopExternalEditorWatch(watchPathRef.current);
    }
    relativePathRef.current = editingStateRef.current.selectedFile ?? null;
    watchPathRef.current = watchPath;
    setEditorName(openedEditorName);
    setConflict(false);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window.api?.skill?.onExternalEditorFileChanged !== "function") {
      return;
    }
    const unsubscribe = window.api.skill.onExternalEditorFileChanged((event) => {
      if (event.path !== watchPathRef.current) return;
      const relativePath = relativePathRef.current;
      if (!relativePath) return;
      if (relativePath in editingStateRef.current.modifiedFiles) {
        setConflict(true);
        return;
      }
      void loadFileContent(relativePath, { force: true });
      onSave?.();
      showToast(
        t("skill.externalEditorReloaded", "已从磁盘刷新 {{file}}", {
          file: relativePath,
        }),
        "success",
      );
    });
    return () => {
      unsubscribe();
      if (watchPathRef.current) {
        void window.api.skill.stopExternalEditorWatch(watchPathRef.current);
      }
    };
  }, [enabled, loadFileContent, onSave, showToast, t]);

  const acceptExternalVersion = useCallback(() => {
    const relativePath = relativePathRef.current;
    if (!relativePath) return;
    setConflict(false);
    discardLocalEdits?.(relativePath);
    void loadFileContent(relativePath, { force: true });
    onSave?.();
  }, [discardLocalEdits, loadFileContent, onSave]);

  const stopSession = useCallback(() => {
    if (watchPathRef.current) {
      void window.api.skill.stopExternalEditorWatch(watchPathRef.current);
    }
    watchPathRef.current = null;
    relativePathRef.current = null;
    setEditorName(null);
    setConflict(false);
  }, []);

  return {
    available: enabled,
    editorName,
    conflict,
    setConflict,
    resolveFilePath,
    handleOpened,
    acceptExternalVersion,
    stopSession,
  };
}
