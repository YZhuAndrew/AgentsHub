import { beforeEach, describe, expect, it } from "vitest";

import {
  MAX_ERROR_LOG_ENTRIES,
  MAX_ERROR_LOG_TEXT_LENGTH,
  resetErrorLogStore,
  useErrorLogStore,
} from "../../../src/renderer/stores/error-log.store";

describe("error log store", () => {
  beforeEach(() => {
    resetErrorLogStore();
  });

  it("records an error with level, message, detail, and unread count", () => {
    useErrorLogStore.getState().addError({
      level: "error",
      message: "克隆失败",
      detail: "network unreachable",
    });

    const { entries, unreadCount } = useErrorLogStore.getState();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: "error",
      message: "克隆失败",
      detail: "network unreachable",
    });
    expect(typeof entries[0]?.timestamp).toBe("number");
    expect(unreadCount).toBe(1);
  });

  it("records warnings and counts both levels as unread", () => {
    useErrorLogStore.getState().addError({ level: "warning", message: "w1" });
    useErrorLogStore.getState().addError({ level: "error", message: "e1" });

    expect(useErrorLogStore.getState().unreadCount).toBe(2);
    expect(
      useErrorLogStore.getState().entries.map((entry) => entry.level),
    ).toEqual(["error", "warning"]);
  });

  it("prepends newest entries first", () => {
    useErrorLogStore.getState().addError({ level: "error", message: "first" });
    useErrorLogStore.getState().addError({ level: "error", message: "second" });

    expect(
      useErrorLogStore.getState().entries.map((entry) => entry.message),
    ).toEqual(["second", "first"]);
  });

  it("truncates oversized message and detail text", () => {
    useErrorLogStore.getState().addError({
      level: "error",
      message: "m".repeat(MAX_ERROR_LOG_TEXT_LENGTH + 500),
      detail: "d".repeat(MAX_ERROR_LOG_TEXT_LENGTH + 500),
    });

    const entry = useErrorLogStore.getState().entries[0];
    expect(entry?.message).toHaveLength(MAX_ERROR_LOG_TEXT_LENGTH);
    expect(entry?.detail).toHaveLength(MAX_ERROR_LOG_TEXT_LENGTH);
  });

  it("caps the log at the maximum entry count, dropping the oldest", () => {
    for (let index = 0; index < MAX_ERROR_LOG_ENTRIES + 10; index += 1) {
      useErrorLogStore
        .getState()
        .addError({ level: "error", message: `err-${index}` });
    }

    const { entries, unreadCount } = useErrorLogStore.getState();
    expect(entries).toHaveLength(MAX_ERROR_LOG_ENTRIES);
    expect(entries[0]?.message).toBe(`err-${MAX_ERROR_LOG_ENTRIES + 9}`);
    expect(entries.at(-1)?.message).toBe(`err-10`);
    expect(unreadCount).toBe(MAX_ERROR_LOG_ENTRIES);
  });

  it("marks all entries read and clears the log", () => {
    useErrorLogStore.getState().addError({ level: "error", message: "a" });
    useErrorLogStore.getState().addError({ level: "error", message: "b" });

    useErrorLogStore.getState().markAllRead();
    expect(useErrorLogStore.getState().unreadCount).toBe(0);
    expect(useErrorLogStore.getState().entries).toHaveLength(2);

    useErrorLogStore.getState().clear();
    expect(useErrorLogStore.getState().entries).toHaveLength(0);
    expect(useErrorLogStore.getState().unreadCount).toBe(0);
  });
});
