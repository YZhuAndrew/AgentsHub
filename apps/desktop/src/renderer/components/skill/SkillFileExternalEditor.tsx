import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDownIcon,
  ExternalLinkIcon,
  EllipsisIcon,
} from "lucide-react";

import type { ExternalEditorInfo } from "@agentshub/shared/types";

import { useToast } from "../ui/Toast";

/** UI-only preference for the last used external editor (localStorage). */
const LAST_EDITOR_PREF_KEY = "prompthub.lastExternalEditorId";

export function readLastExternalEditorId(): string | null {
  try {
    return localStorage.getItem(LAST_EDITOR_PREF_KEY);
  } catch {
    return null;
  }
}

function writeLastExternalEditorId(editorId: string | null): void {
  try {
    if (editorId) {
      localStorage.setItem(LAST_EDITOR_PREF_KEY, editorId);
    } else {
      localStorage.removeItem(LAST_EDITOR_PREF_KEY);
    }
  } catch {
    // Preference persistence is best-effort; opening still works.
  }
}

let editorsCache: ExternalEditorInfo[] | null = null;
let editorsCachePromise: Promise<ExternalEditorInfo[]> | null = null;

/** Editors detected on this machine, fetched once per session. */
export function useExternalEditorList(enabled: boolean): {
  editors: ExternalEditorInfo[];
  loaded: boolean;
} {
  const [editors, setEditors] = useState<ExternalEditorInfo[]>(
    () => editorsCache ?? [],
  );
  const [loaded, setLoaded] = useState(Boolean(editorsCache));
  useEffect(() => {
    if (!enabled || editorsCachePromise) {
      if (editorsCache) setLoaded(true);
      return;
    }
    editorsCachePromise = window.api.skill
      .listExternalEditors()
      .then((result) => {
        editorsCache = result;
        setEditors(result);
        setLoaded(true);
        return result;
      })
      .catch(() => {
        setLoaded(true);
        return [] as ExternalEditorInfo[];
      });
  }, [enabled]);
  return { editors, loaded };
}

export interface ExternalEditorOpenRequest {
  editorId?: string;
  appPath?: string;
}

/** Resolves the absolute disk path of the currently selected file. */
export type ExternalFilePathResolver = () => Promise<string | null>;

/**
 * Toolbar entry for opening the current file in an external editor. Renders
 * nothing when the runtime lacks the bridge (web) or the caller disables it.
 */
export function SkillFileExternalEditorButton({
  disabled,
  onOpened,
  resolveFilePath,
}: {
  disabled?: boolean;
  onOpened: (editorName: string, watchPath: string) => void;
  resolveFilePath: ExternalFilePathResolver;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const available =
    typeof window.api?.skill?.openWithExternalEditor === "function";
  const { editors } = useExternalEditorList(available);
  const [menuOpen, setMenuOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastEditorId = readLastExternalEditorId();

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const openWith = useCallback(
    async (request: ExternalEditorOpenRequest, editorName: string) => {
      setOpening(true);
      try {
        const filePath = await resolveFilePath();
        if (!filePath) return;
        const result = await window.api.skill.openWithExternalEditor({
          ...request,
          filePath,
        });
        if (request.editorId) {
          writeLastExternalEditorId(request.editorId);
        }
        setMenuOpen(false);
        onOpened(editorName, result.watchPath);
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : t("skill.externalEditorOpenFailed", "打开外部编辑器失败"),
          "error",
        );
      } finally {
        setOpening(false);
      }
    },
    [onOpened, resolveFilePath, showToast, t],
  );

  const chooseOtherApp = useCallback(async () => {
    try {
      const appPath = await window.api.skill.selectExternalEditorApp();
      if (!appPath) return;
      const name = appPath.split("/").pop()?.replace(/\.app$/i, "") ?? appPath;
      await openWith({ appPath }, name);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : String(error),
        "error",
      );
    }
  }, [openWith, showToast]);

  if (!available) return null;
  const orderedEditors = [...editors].sort((left, right) => {
    if (left.id === lastEditorId) return -1;
    if (right.id === lastEditorId) return 1;
    return 0;
  });

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        className="skill-file-editor__editor-tab skill-file-editor__editor-tab--icon"
        disabled={disabled || opening}
        onClick={() => setMenuOpen((prev) => !prev)}
        title={t("skill.externalEditorOpen", "用外部编辑器打开")}
        aria-label={t("skill.externalEditorOpen", "用外部编辑器打开")}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
      >
        {opening ? (
          <ExternalLinkIcon
            aria-hidden="true"
            style={{ width: "0.875rem", height: "0.875rem" }}
          />
        ) : (
          <>
            <ExternalLinkIcon
              aria-hidden="true"
              style={{ width: "0.875rem", height: "0.875rem" }}
            />
            <ChevronDownIcon
              aria-hidden="true"
              style={{ width: "0.5rem", height: "0.5rem" }}
            />
          </>
        )}
      </button>
      {menuOpen ? (
        <div
          role="menu"
          aria-label={t("skill.externalEditorOpen", "用外部编辑器打开")}
          className="absolute right-0 top-full z-30 mt-1 min-w-44 rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          {orderedEditors.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              {t(
                "skill.externalEditorNoneFound",
                "未检测到已安装的编辑器，可选择其他应用",
              )}
            </p>
          ) : (
            orderedEditors.map((editor) => (
              <button
                key={editor.id}
                type="button"
                role="menuitem"
                disabled={opening}
                onClick={() => void openWith({ editorId: editor.id }, editor.name)}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-accent disabled:opacity-50"
              >
                <span className="flex-1 truncate">{editor.name}</span>
                {editor.id === lastEditorId ? (
                  <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                    {t("skill.externalEditorLastUsed", "上次使用")}
                  </span>
                ) : null}
              </button>
            ))
          )}
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            role="menuitem"
            disabled={opening}
            onClick={() => void chooseOtherApp()}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <EllipsisIcon aria-hidden="true" className="h-3.5 w-3.5" />
            {t("skill.externalEditorChooseOther", "选择其他应用…")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Status strip shown while an external editor session is active. */
export function SkillFileExternalEditorBanner({
  conflict,
  editorName,
  file,
  onAccept,
  onDismiss,
  onStop,
}: {
  conflict: boolean;
  editorName: string;
  file: string | null;
  onAccept: () => void;
  onDismiss: () => void;
  onStop: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="skill-file-editor__external-banner">
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {conflict
          ? t("skill.externalEditorConflict", "文件已被外部修改，当前有未保存编辑")
          : t(
              "skill.externalEditorActive",
              "正在使用 {{name}} 编辑 {{file}}，保存后自动刷新",
              { name: editorName, file },
            )}
      </span>
      {conflict ? (
        <>
          <button
            type="button"
            className="skill-file-editor__editor-tab"
            onClick={onAccept}
          >
            {t("skill.externalEditorLoadExternal", "加载外部版本")}
          </button>
          <button
            type="button"
            className="skill-file-editor__editor-tab"
            onClick={onDismiss}
          >
            {t("skill.externalEditorDismiss", "忽略")}
          </button>
        </>
      ) : null}
      <button
        type="button"
        className="skill-file-editor__editor-tab"
        onClick={onStop}
      >
        {t("skill.externalEditorStop", "停止")}
      </button>
    </div>
  );
}
