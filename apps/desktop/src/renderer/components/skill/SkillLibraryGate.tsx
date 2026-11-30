import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FolderOpenIcon } from "lucide-react";

import { useUIStore } from "../../stores/ui.store";

type RootsResult = {
  ok: boolean;
  roots?: Array<{ id: string }>;
};

/**
 * Gate for the skill page: until at least one skill library folder is
 * configured, installs and imports have nowhere to write, so the guide
 * replaces the list. The first check is in-flight tolerant — the page stays
 * visible rather than flashing an empty state.
 * 技能页门禁：未设置技能库目录前安装与导入无处落盘，以引导页替代列表。
 * 首次检查进行中保持列表可见，避免空态闪烁。
 */
export function SkillLibraryGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const requestSettingsSection = useUIStore(
    (state) => state.requestSettingsSection,
  );
  const [gated, setGated] = useState<boolean | null>(null);

  useEffect(() => {
    // Window refocus triggers a coalesced rescan so external edits surface
    // without a manual refresh; consumers listen for the follow-up event.
    // 窗口重新聚焦触发合并重扫，外部改动无需手动刷新；消费方监听后续事件。
    const onFocus = (): void => {
      const api = (
        window as unknown as {
          api?: {
            skill?: {
              library?: {
                focusRefresh?: () => Promise<unknown>;
              };
            };
          };
        }
      ).api;
      void api?.skill?.library?.focusRefresh?.().then(() => {
        window.dispatchEvent(new CustomEvent("skill-library:rescanned"));
      });
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const check = async (): Promise<void> => {
      const api = (
        window as unknown as {
          api?: {
            skill?: {
              library?: { getRoots: () => Promise<RootsResult> };
            };
          };
        }
      ).api;
      const result = await api?.skill?.library?.getRoots?.();
      if (cancelled) return;
      if (!result || !result.ok || !result.roots) {
        // Unreadable state must not brick the page; the settings section
        // remains reachable for setup or repair.
        setGated(false);
        return;
      }
      setGated(result.roots.length === 0);
    };
    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  if (gated === null || gated === false) {
    return <>{children}</>;
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
      <FolderOpenIcon className="h-10 w-10 text-muted-foreground" />
      <p className="text-sm font-medium">
        {t("settings.skillLibrary.empty")}
      </p>
      <p className="max-w-md text-xs text-muted-foreground">
        {t("settings.skillLibrary.emptyDesc")}
      </p>
      <button
        type="button"
        className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
        onClick={() => requestSettingsSection("skill")}
      >
        {t("settings.skillLibrary.goSettings")}
      </button>
    </div>
  );
}
