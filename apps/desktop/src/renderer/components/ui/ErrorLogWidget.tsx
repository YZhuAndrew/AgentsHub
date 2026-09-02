import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangleIcon,
  BellIcon,
  CheckIcon,
  CopyIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react";
import {
  useErrorLogStore,
  type ErrorLogEntry,
} from "../../stores/error-log.store";

function formatEntryTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}

function ErrorLogEntryRow({ entry }: { entry: ErrorLogEntry }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copyText = entry.detail
    ? `${entry.message}\n${entry.detail}`
    : entry.message;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error("Failed to copy error entry:", error);
    }
  };

  return (
    <li className="rounded-lg border border-border bg-background/60 p-2.5">
      <div className="flex items-start gap-2">
        {entry.level === "error" ? (
          <XCircleIcon
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500"
          />
        ) : (
          <AlertTriangleIcon
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p
              data-testid="error-log-entry-message"
              className="min-w-0 break-words text-sm font-medium text-foreground"
            >
              {entry.message}
            </p>
            <span className="flex-shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {formatEntryTime(entry.timestamp)}
            </span>
          </div>
          {entry.detail ? (
            <p
              data-testid="error-log-entry-detail"
              className="mt-1 break-words font-mono text-[11px] leading-relaxed text-muted-foreground"
            >
              {entry.detail}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          data-testid="error-log-copy"
          onClick={() => void handleCopy()}
          className="flex-shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={copied ? t("errorLog.copied") : t("errorLog.copy")}
          title={copied ? t("errorLog.copied") : t("errorLog.copy")}
        >
          {copied ? (
            <CheckIcon
              aria-hidden="true"
              className="h-3.5 w-3.5 text-green-500"
            />
          ) : (
            <CopyIcon aria-hidden="true" className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </li>
  );
}

/**
 * Floating error-center entry point: records arrive from the toast system
 * (see ToastProvider); the badge shows unread errors/warnings and the
 * panel lists the persistent history with copy/clear actions.
 */
export function ErrorLogWidget() {
  const { t } = useTranslation();
  const entries = useErrorLogStore((state) => state.entries);
  const unreadCount = useErrorLogStore((state) => state.unreadCount);
  const markAllRead = useErrorLogStore((state) => state.markAllRead);
  const clear = useErrorLogStore((state) => state.clear);
  const [isOpen, setIsOpen] = useState(false);

  const togglePanel = () => {
    setIsOpen((previous) => {
      const next = !previous;
      if (next) {
        markAllRead();
      }
      return next;
    });
  };

  return (
    <>
      {isOpen ? (
        <div
          role="dialog"
          aria-label={t("errorLog.title")}
          className="fixed bottom-16 right-6 z-[9990] flex max-h-[60vh] w-96 flex-col rounded-xl border border-border bg-card shadow-2xl"
        >
          <div className="flex flex-shrink-0 items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-sm font-semibold text-foreground">
              {t("errorLog.title")}
            </span>
            <button
              type="button"
              data-testid="error-log-clear"
              onClick={clear}
              disabled={entries.length === 0}
              className="flex items-center gap-1 rounded p-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              aria-label={t("errorLog.clear")}
            >
              <Trash2Icon aria-hidden="true" className="h-3.5 w-3.5" />
              {t("errorLog.clear")}
            </button>
          </div>
          {entries.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-sm text-muted-foreground">
              {t("errorLog.empty")}
            </p>
          ) : (
            <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5">
              {entries.map((entry) => (
                <ErrorLogEntryRow key={entry.id} entry={entry} />
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <button
        type="button"
        data-testid="error-log-button"
        onClick={togglePanel}
        aria-label={t("errorLog.title")}
        title={t("errorLog.title")}
        aria-expanded={isOpen}
        className="fixed bottom-6 right-6 z-[9990] flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-lg transition-colors hover:border-primary/40 hover:text-primary"
      >
        <BellIcon aria-hidden="true" className="h-5 w-5" />
        {unreadCount > 0 && !isOpen ? (
          <span
            data-testid="error-log-unread-count"
            className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>
    </>
  );
}
