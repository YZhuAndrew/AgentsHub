import { gunzipSync } from "fflate";
import * as fs from "fs/promises";
import path from "node:path";
import { shouldIgnoreSkillDirectoryEntry } from "@agentshub/shared/utils/skill-identity";
import {
  MAX_SKILL_PACKAGE_DEPTH,
  MAX_SKILL_PACKAGE_FILE_BYTES,
  MAX_SKILL_PACKAGE_FILES,
  MAX_SKILL_PACKAGE_PATH_LENGTH,
  MAX_SKILL_PACKAGE_TOTAL_BYTES,
} from "@agentshub/shared/constants/skill-package";
import { isPathWithin } from "./skill-installer-internal";

/**
 * Bounded .tar.gz extraction for GitHub codeload fallbacks. Mirrors the zip
 * extractor's budget and traversal guards; symlinks and hardlinks are never
 * materialized so an archive cannot escape the staging directory.
 */

type TarBudget = { fileCount: number; totalBytes: number };

type TarEntry = {
  path: string;
  type: string;
  size: number;
  contentOffset: number;
};

function normalizeTarFilePath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, "/");
  const relativePath = normalized.replace(/\/+$/g, "");
  const parts = relativePath.split("/");
  if (
    !relativePath ||
    relativePath.length > MAX_SKILL_PACKAGE_PATH_LENGTH ||
    normalized.includes("\0") ||
    normalized.startsWith("/") ||
    /^[a-z]:\//i.test(normalized) ||
    parts.some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(
      "Path traversal detected: tar entry is outside package directory",
    );
  }
  if (parts.length > MAX_SKILL_PACKAGE_DEPTH + 1) {
    throw new Error("Skill package directory depth limit exceeded");
  }
  if (shouldIgnoreSkillDirectoryEntry(relativePath)) return null;
  return relativePath;
}

function consumeTarBudget(budget: TarBudget, fileSize: number): void {
  budget.fileCount += 1;
  if (budget.fileCount > MAX_SKILL_PACKAGE_FILES) {
    throw new Error("Skill package contains too many files");
  }
  if (fileSize > MAX_SKILL_PACKAGE_FILE_BYTES) {
    throw new Error("Skill package file size limit exceeded");
  }
  budget.totalBytes += fileSize;
  if (budget.totalBytes > MAX_SKILL_PACKAGE_TOTAL_BYTES) {
    throw new Error("Skill package total size limit exceeded");
  }
}

function readTarString(block: Uint8Array, offset: number, length: number) {
  const slice = block.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  const text = new TextDecoder("utf-8").decode(
    end === -1 ? slice : slice.subarray(0, end),
  );
  return text;
}

function readTarSize(block: Uint8Array, offset = 124): number {
  // Octal, possibly NUL- or space-padded; GNU may also mark large sizes with
  // a leading byte 0xff — those require the pax size header anyway.
  let text = "";
  for (let index = 0; index < 12; index += 1) {
    const byte = block[offset + index];
    if (byte === 0 || byte === 0x20) {
      if (text.length > 0) break;
      continue;
    }
    text += String.fromCharCode(byte);
  }
  const size = Number.parseInt(text.trim() || "0", 8);
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new Error("Invalid tar entry size");
  }
  return size;
}

function parsePaxRecords(content: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  const text = new TextDecoder("utf-8").decode(content);
  let cursor = 0;
  while (cursor < text.length) {
    const spaceIndex = text.indexOf(" ", cursor);
    if (spaceIndex === -1) break;
    const recordLength = Number.parseInt(text.slice(cursor, spaceIndex), 10);
    if (!Number.isSafeInteger(recordLength) || recordLength <= 0) break;
    // Record = "<len> <key>=<value>\n"; the value ends before the newline.
    const recordEnd = cursor + recordLength;
    if (recordEnd > text.length) break;
    const body = text.slice(spaceIndex + 1, recordEnd - 1);
    const equalsIndex = body.indexOf("=");
    if (equalsIndex !== -1) {
      records.set(body.slice(0, equalsIndex), body.slice(equalsIndex + 1));
    }
    cursor = recordEnd;
  }
  return records;
}

function roundUpToBlock(size: number): number {
  return Math.ceil(size / 512) * 512;
}

function isZeroBlock(block: Uint8Array): boolean {
  return block.every((byte) => byte === 0);
}

function collectTarEntries(
  tar: Uint8Array,
): Array<TarEntry & { overridePath?: string }> {
  const entries: Array<TarEntry & { overridePath?: string; linkOnly?: boolean }> =
    [];
  let paxPath: string | undefined;
  let paxSize: number | undefined;
  let gnuLongName: string | undefined;
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (isZeroBlock(header)) break;
    const size = readTarSize(header);
    const type = String.fromCharCode(header[156] ?? 0x30);
    const dataOffset = offset + 512;
    const nextOffset = dataOffset + roundUpToBlock(size);
    if (type === "x") {
      const records = parsePaxRecords(tar.subarray(dataOffset, dataOffset + size));
      paxPath = records.get("path");
      const paxSizeValue = records.get("size");
      paxSize = paxSizeValue === undefined ? undefined : Number(paxSizeValue);
      offset = nextOffset;
      continue;
    }
    if (type === "g") {
      // Global pax header: defaults only; nothing to apply per-entry.
      offset = nextOffset;
      continue;
    }
    if (type === "L") {
      // GNU long name: content is the next entry's path.
      gnuLongName = new TextDecoder("utf-8").decode(
        tar.subarray(dataOffset, dataOffset + size),
      ).replace(/\0+$/, "");
      offset = nextOffset;
      continue;
    }
    let entryPath = paxPath ?? gnuLongName ?? readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    if (!paxPath && !gnuLongName && prefix) {
      entryPath = `${prefix}/${entryPath}`;
    }
    const entrySize = type === "0" || type === "\0" ? paxSize ?? size : size;
    entries.push({
      path: entryPath,
      type,
      size: entrySize,
      contentOffset: dataOffset,
    });
    paxPath = undefined;
    paxSize = undefined;
    gnuLongName = undefined;
    offset = nextOffset;
  }
  return entries;
}

/** Strip the single top-level `repo-ref/` directory GitHub tarballs add so
 * the extracted layout matches a `git clone` working tree. */
function getStripPrefix(entries: TarEntry[]): string | null {
  const meaningful = entries.filter((entry) => entry.path && entry.type !== "x");
  if (meaningful.length === 0) return null;
  const first = meaningful[0].path.split("/")[0];
  if (!first) return null;
  const allShare = meaningful.every(
    (entry) => entry.path === first || entry.path.startsWith(`${first}/`),
  );
  return allShare ? `${first}/` : null;
}

export async function extractSkillTarGzArchive(
  archiveBytes: Uint8Array,
  extractDir: string,
  options: { stripTopLevelDir?: boolean } = {},
): Promise<void> {
  const tar = gunzipSync(archiveBytes);
  const entries = collectTarEntries(tar);
  const stripPrefix = options.stripTopLevelDir
    ? getStripPrefix(entries)
    : null;

  const budget: TarBudget = { fileCount: 0, totalBytes: 0 };
  const identities = new Set<string>();
  await fs.mkdir(extractDir, { recursive: true });

  for (const entry of entries) {
    if (entry.type === "x" || entry.type === "g" || entry.type === "L") continue;
    // Symlinks and hardlinks are never materialized: a tarball cannot create
    // links that escape the staging directory or alias managed files.
    if (entry.type === "2" || entry.type === "1") continue;
    const rawPath = stripPrefix
      ? entry.path.startsWith(stripPrefix)
        ? entry.path.slice(stripPrefix.length)
        : entry.path
      : entry.path;
    if (!rawPath) continue;
    if (entry.type === "5") continue; // directories are created on write
    const relativePath = normalizeTarFilePath(rawPath);
    if (!relativePath) continue;
    const identity = relativePath.toLowerCase();
    if (identities.has(identity)) {
      throw new Error(`Skill package contains duplicate path: ${relativePath}`);
    }
    identities.add(identity);
    consumeTarBudget(budget, entry.size);
    const targetPath = path.resolve(extractDir, relativePath);
    if (!isPathWithin(extractDir, targetPath)) {
      throw new Error(
        "Path traversal detected: tar entry is outside package directory",
      );
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(
      targetPath,
      tar.subarray(entry.contentOffset, entry.contentOffset + entry.size),
    );
  }
}
