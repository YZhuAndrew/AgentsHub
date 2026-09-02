import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ErrorLogLevel = "error" | "warning";

export interface ErrorLogEntry {
  id: string;
  level: ErrorLogLevel;
  message: string;
  detail?: string;
  timestamp: number;
}

export const MAX_ERROR_LOG_ENTRIES = 100;
export const MAX_ERROR_LOG_TEXT_LENGTH = 2000;
export const ERROR_LOG_STORAGE_KEY = "prompthub-error-log";

export function truncateErrorText(
  value: string | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  return value.length > MAX_ERROR_LOG_TEXT_LENGTH
    ? value.slice(0, MAX_ERROR_LOG_TEXT_LENGTH)
    : value;
}

interface ErrorLogState {
  entries: ErrorLogEntry[];
  unreadCount: number;
  addError: (input: {
    level: ErrorLogLevel;
    message: string;
    detail?: string;
  }) => void;
  markAllRead: () => void;
  clear: () => void;
}

let entryCounter = 0;

export const useErrorLogStore = create<ErrorLogState>()(
  persist(
    (set) => ({
      entries: [],
      unreadCount: 0,
      addError: ({ level, message, detail }) => {
        entryCounter += 1;
        const entry: ErrorLogEntry = {
          id: `${Date.now()}-${entryCounter}`,
          level,
          message: truncateErrorText(message) ?? "",
          ...(detail ? { detail: truncateErrorText(detail) } : {}),
          timestamp: Date.now(),
        };
        set((state) => ({
          entries: [entry, ...state.entries].slice(0, MAX_ERROR_LOG_ENTRIES),
          unreadCount: Math.min(state.unreadCount + 1, MAX_ERROR_LOG_ENTRIES),
        }));
      },
      markAllRead: () => set({ unreadCount: 0 }),
      clear: () => set({ entries: [], unreadCount: 0 }),
    }),
    {
      name: ERROR_LOG_STORAGE_KEY,
      partialize: (state) => ({
        entries: state.entries,
        unreadCount: state.unreadCount,
      }),
    },
  ),
);

/**
 * Reset to empty state. Tests use this to simulate a fresh install;
 * real reloads rehydrate from localStorage through persist.
 */
export function resetErrorLogStore(): void {
  useErrorLogStore.setState({ entries: [], unreadCount: 0 });
}
