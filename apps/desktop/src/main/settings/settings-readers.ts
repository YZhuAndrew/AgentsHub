import { setCanonicalSkillMaxPackageFileBytes } from "@agentshub/core";
import {
  DEFAULT_SKILL_PACKAGE_MAX_FILE_MB,
  normalizeSkillPackageMaxFileMb,
} from "@agentshub/shared/types";

import type Database from "../database/sqlite";

const BYTES_PER_MB = 1024 * 1024;

let canonicalGithubTokenReader: (() => string | null) | null = null;

export function configureCanonicalGithubTokenReader(
  reader: (() => string | null) | null,
): void {
  canonicalGithubTokenReader = reader;
}

export function readBooleanSetting(
  db: Database.Database,
  key: string,
): boolean | null {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    if (!row) {
      return null;
    }
    return JSON.parse(row.value) === true;
  } catch (error) {
    console.error(`Failed to read ${key} setting:`, error);
    return null;
  }
}

export function getMinimizeOnLaunchSetting(db: Database.Database): boolean {
  return readBooleanSetting(db, "minimizeOnLaunch") ?? false;
}

export function getShowTrayIconSetting(db: Database.Database): boolean {
  return readBooleanSetting(db, "showTrayIcon") ?? false;
}

export function readGithubTokenSetting(db: Database.Database): string | null {
  try {
    const canonical = canonicalGithubTokenReader?.();
    if (canonical) return canonical;
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(
      "githubToken",
    ) as { value: string } | undefined;
    if (!row) {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(row.value);
    } catch {
      parsed = row.value;
    }

    if (typeof parsed !== "string") {
      return null;
    }

    if (/[\r\n\x00-\x1f\x7f]/.test(parsed)) {
      return null;
    }

    const trimmed = parsed.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch (error) {
    console.error("Failed to read githubToken setting:", error);
    return null;
  }
}

export function getSkillPackageMaxFileMbSetting(db: Database.Database): number {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(
      "skillPackageMaxFileMb",
    ) as { value: string } | undefined;
    if (!row) {
      return DEFAULT_SKILL_PACKAGE_MAX_FILE_MB;
    }
    return normalizeSkillPackageMaxFileMb(JSON.parse(row.value));
  } catch (error) {
    console.error("Failed to read skillPackageMaxFileMb setting:", error);
    return DEFAULT_SKILL_PACKAGE_MAX_FILE_MB;
  }
}

export function applySkillPackageSizeLimitSetting(db: Database.Database): void {
  setCanonicalSkillMaxPackageFileBytes(
    getSkillPackageMaxFileMbSetting(db) * BYTES_PER_MB,
  );
}
