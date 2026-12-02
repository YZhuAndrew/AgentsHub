import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DatabaseIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  StarIcon,
  TrashIcon,
} from "lucide-react";

import type {
  SkillLibraryRescanSummary,
  SkillLibraryRoot,
} from "@agentshub/shared/types";

import { ConfirmDialog } from "../ui/ConfirmDialog";
import { SettingSection } from "./shared";

const SkillLibraryMigrationDialog = lazy(() =>
  import("./SkillLibraryMigrationDialog").then((module) => ({
    default: module.SkillLibraryMigrationDialog,
  })),
);

type LibraryApi = {
  getRoots: () => Promise<{ ok: boolean; roots?: SkillLibraryRoot[] }>;
  addRoot: (path: string) => Promise<{
    ok: boolean;
    roots?: SkillLibraryRoot[];
    summary?: SkillLibraryRescanSummary;
    errorCode?: string;
    detail?: string;
  }>;
  removeRoot: (rootId: string) => Promise<{
    ok: boolean;
    roots?: SkillLibraryRoot[];
    summary?: SkillLibraryRescanSummary;
    errorCode?: string;
    detail?: string;
  }>;
  setDefaultRoot: (rootId: string) => Promise<{
    ok: boolean;
    roots?: SkillLibraryRoot[];
    errorCode?: string;
    detail?: string;
  }>;
  rescan: () => Promise<{
    ok: boolean;
    roots?: SkillLibraryRoot[];
    summary?: SkillLibraryRescanSummary;
    errorCode?: string;
    detail?: string;
  }>;
};

function libraryApi(): LibraryApi | null {
  const api = (
    window as unknown as {
      api?: { skill?: { library?: LibraryApi } };
    }
  ).api;
  return api?.skill?.library ?? null;
}

function errorKey(errorCode: string): string {
  return `settings.skillLibrary.errors.${errorCode}`;
}

/**
 * Settings section for the user-owned skill library directories. The list is
 * the single source for install targets; files are never touched on removal.
 * 技能库目录设置区块。目录列表是安装目标的唯一来源；移除绝不触碰文件。
 */
export function SkillLibrarySettingsSection() {
  const { t } = useTranslation();
  const [roots, setRoots] = useState<SkillLibraryRoot[]>([]);
  const [summary, setSummary] = useState<SkillLibraryRescanSummary | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showMigration, setShowMigration] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<SkillLibraryRoot | null>(
    null,
  );

  const applyFailure = useCallback(
    (result: { ok: boolean; errorCode?: string; detail?: string }): boolean => {
      if (result.ok) {
        setActionError(null);
        return true;
      }
      const code = result.errorCode ?? "internal-error";
      const translated = t(errorKey(code));
      const message =
        translated !== errorKey(code) ? translated : (result.detail ?? code);
      setActionError(message);
      return false;
    },
    [t],
  );

  const refreshSummary = useCallback(async () => {
    const api = libraryApi();
    if (!api) return;
    const result = await api.rescan();
    // Rescan never changes the root list — roots update only through
    // getRoots/add/remove/set-default — it just refreshes counts and status.
    // 重扫不改变目录列表——列表只由读取/添加/移除/设默认更新——它只刷新
    // 数量与状态。
    if (applyFailure(result)) {
      setSummary(result.summary ?? null);
    }
  }, [applyFailure]);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      const api = libraryApi();
      if (!api) {
        setLoading(false);
        return;
      }
      try {
        const result = await api.getRoots();
        if (cancelled) return;
        if (!result.ok || !result.roots) {
          setLoading(false);
          return;
        }
        setRoots(result.roots);
        if (result.roots.length > 0) {
          const rescanResult = await api.rescan();
          if (cancelled) return;
          if (rescanResult.ok) {
            setSummary(rescanResult.summary ?? null);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAdd = useCallback(async () => {
    const electron = window as unknown as {
      electron?: { selectFolder?: () => Promise<string | null> };
    };
    const selected = (await electron.electron?.selectFolder?.()) ?? null;
    if (!selected) return;
    const api = libraryApi();
    if (!api) return;
    setBusy(true);
    try {
      const result = await api.addRoot(selected);
      if (applyFailure(result) && result.roots) {
        setRoots(result.roots);
        setSummary(result.summary ?? null);
      }
    } finally {
      setBusy(false);
    }
  }, [applyFailure]);

  const handleRemove = useCallback(async () => {
    if (!pendingRemove) return;
    const api = libraryApi();
    if (!api) return;
    setBusy(true);
    try {
      const result = await api.removeRoot(pendingRemove.id);
      if (applyFailure(result) && result.roots) {
        setRoots(result.roots);
        setSummary(result.summary ?? null);
      }
      setPendingRemove(null);
    } finally {
      setBusy(false);
    }
  }, [applyFailure, pendingRemove]);

  const handleSetDefault = useCallback(
    async (rootId: string) => {
      const api = libraryApi();
      if (!api) return;
      setBusy(true);
      try {
        const result = await api.setDefaultRoot(rootId);
        if (applyFailure(result) && result.roots) {
          setRoots(result.roots);
        }
      } finally {
        setBusy(false);
      }
    },
    [applyFailure],
  );

  const statusByRoot = new Map(
    (summary?.byRoot ?? []).map((status) => [status.rootId, status]),
  );

  return (
    <SettingSection title={t("settings.skillLibrary.title")}>
      <div className="px-4 py-3 text-xs text-muted-foreground">
        {t("settings.skillLibrary.description")}
      </div>
      {roots.length === 0 && !loading ? (
        <div className="px-4 py-8 text-center">
          <p className="text-sm font-medium">
            {t("settings.skillLibrary.empty")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("settings.skillLibrary.emptyDesc")}
          </p>
        </div>
      ) : (
        roots.map((root) => {
          const status = statusByRoot.get(root.id);
          const isDefault = roots[0]?.id === root.id;
          return (
            <div
              key={root.id}
              data-root-row={root.id}
              data-testid={isDefault ? "root-row-default" : undefined}
              className="flex items-center justify-between px-4 py-3 border-b border-border/70 last:border-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span className="truncate" title={root.path}>
                    {root.path}
                  </span>
                  {isDefault ? (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">
                      {t("settings.skillLibrary.defaultBadge")}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {status?.status === "unavailable"
                    ? t("settings.skillLibrary.unavailable")
                    : t("settings.skillLibrary.count", {
                        skillCount: status?.entryCount ?? 0,
                      })}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!isDefault ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void handleSetDefault(root.id)}
                  >
                    <StarIcon className="h-3.5 w-3.5" />
                    {t("settings.skillLibrary.setDefault")}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-destructive disabled:opacity-50"
                  disabled={busy}
                  onClick={() => setPendingRemove(root)}
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                  {t("settings.skillLibrary.remove")}
                </button>
              </div>
            </div>
          );
        })
      )}
      {actionError ? (
        <div className="px-4 py-2 text-xs text-destructive" role="alert">
          {actionError}
        </div>
      ) : null}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          disabled={busy}
          onClick={() => void handleAdd()}
        >
          <FolderOpenIcon className="h-4 w-4" />
          {t("settings.skillLibrary.add")}
        </button>
        <button
          type="button"
          data-testid="open-skill-migration"
          className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 px-3 py-1.5 text-sm text-primary hover:bg-primary/5 disabled:opacity-50"
          disabled={busy}
          onClick={() => setShowMigration(true)}
        >
          <DatabaseIcon className="h-4 w-4" />
          {t("settings.skillLibrary.migrate", "迁移到技能库")}
        </button>
        </div>
        <button
          type="button"
          aria-label={t("settings.skillLibrary.refresh")}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted/40 disabled:opacity-50"
          disabled={busy || roots.length === 0}
          onClick={() => void refreshSummary()}
        >
          <RefreshCwIcon className="h-4 w-4" />
          {t("settings.skillLibrary.refresh")}
        </button>
      </div>
      {summary ? (
        <div className="px-4 pb-3 text-xs text-muted-foreground">
          {t("settings.skillLibrary.rescanSummary", {
            entries: summary.counts.entries,
            created: summary.counts.created,
            moved: summary.counts.moved,
            markedMissing: summary.counts.markedMissing,
          })}
        </div>
      ) : null}
      {showMigration ? (
        <Suspense fallback={null}>
          <SkillLibraryMigrationDialog
            onClose={() => setShowMigration(false)}
            onMigrated={() => refreshSummary()}
          />
        </Suspense>
      ) : null}
      <ConfirmDialog
        isOpen={pendingRemove !== null}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => void handleRemove()}
        title={t("settings.skillLibrary.removeTitle")}
        message={t("settings.skillLibrary.removeDesc")}
        confirmText={t("settings.skillLibrary.confirmRemove")}
        cancelText={t("common.cancel")}
        variant="destructive"
        isLoading={busy}
      />
    </SettingSection>
  );
}
