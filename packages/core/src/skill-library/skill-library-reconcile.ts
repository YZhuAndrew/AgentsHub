import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import type {
  SkillLibraryDB,
  SkillLibraryIndexRow,
} from "@agentshub/db";
import type { SkillLibraryScanResult } from "@agentshub/shared/types";

import {
  resolveSkillLibraryPath,
} from "./skill-library-root";

export type { SkillLibraryPick } from "./skill-library-discovery";

export interface SkillLibraryMoveRecord {
  skillId: string;
  name: string;
  fromRootId: string;
  toRootId: string;
  fromPath: string;
  toPath: string;
}

export interface SkillLibraryReconcileResult {
  hits: string[];
  created: string[];
  moved: SkillLibraryMoveRecord[];
  markedMissing: string[];
  markedUnavailable: string[];
  ambiguous: Array<{ name: string; candidates: number; libraryPath: string }>;
}

function readFullSkillMd(rootPath: string, libraryPath: string): string {
  const absolutePath = resolveSkillLibraryPath(rootPath, libraryPath);
  return fs.readFileSync(path.join(absolutePath, "SKILL.md"), "utf8");
}

function skillDirectory(rootPath: string, libraryPath: string): string {
  return path.join(rootPath, ...libraryPath.split("/"));
}

function contentHash(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Align the skill index with one discovery pass. The index is derived state:
 * derived columns are refreshed on hit, user columns are never written, and
 * rows are only marked missing/unavailable — never deleted. Movement is
 * recognized by (name, SKILL.md content hash); with exactly one candidate
 * the original row is adopted across roots.
 * 把技能索引与一次扫描对齐。索引是派生状态：命中刷新派生列，绝不写用户列，
 * 行只会被标记缺失/不可用而不会删除。移动按（名称、SKILL.md 内容哈希）识别，
 * 恰有一个候选时跨目录继承原行。
 */
export function reconcileSkillLibraryIndex(
  libraryDb: SkillLibraryDB,
  scan: SkillLibraryScanResult,
): SkillLibraryReconcileResult {
  const result: SkillLibraryReconcileResult = {
    hits: [],
    created: [],
    moved: [],
    markedMissing: [],
    markedUnavailable: [],
    ambiguous: [],
  };

  const rootPaths = new Map(
    scan.roots.map((status) => [status.rootId, status.path]),
  );
  const unavailableRoots = new Set(
    scan.roots
      .filter((status) => status.status === "unavailable")
      .map((status) => status.rootId),
  );

  const existingRows = libraryDb.listLibraryRows();
  const rowsByLocation = new Map(
    existingRows.map((row) => [
      `${row.library_root_id}|${row.library_path}`,
      row,
    ]),
  );
  const matchedRowIds = new Set<string>();
  // Movement candidates: rows that could have been the predecessor of an
  // unmatched entry. An active row whose location disappeared between scans
  // or an already-missing row both qualify; migration-conflict and
  // unavailable-root rows never do.
  // 移动候选：可能是未命中条目前身的行。两次扫描之间位置消失的 active 行与
  // 已经缺失的行都算；待比对行与不可用根下的行绝不参与。
  const candidateRows = existingRows.filter(
    (row) => row.library_state === "active" || row.library_state === "missing",
  );

  for (const entry of scan.entries) {
    const rootPath = rootPaths.get(entry.rootId);
    if (!rootPath) continue;
    const key = `${entry.rootId}|${entry.libraryPath}`;
    const existing = rowsByLocation.get(key);
    let fullContent: string;
    try {
      fullContent = readFullSkillMd(rootPath, entry.libraryPath);
    } catch {
      // Directory vanished between discovery and reconcile: leave the row
      // untouched; the sweep below decides its state.
      continue;
    }

    const entryHash = contentHash(fullContent);

    if (existing) {
      matchedRowIds.add(existing.id);
      const contentChanged = (existing.content ?? "") !== fullContent;
      const cheapChanged =
        existing.name !== entry.name ||
        (existing.description ?? "") !== entry.description ||
        (existing.name_source ?? "") !== entry.nameSource ||
        (existing.repo_kind ?? "") !== entry.repoKind ||
        (existing.repo_path ?? "") !== entry.repoPath ||
        (existing.source_url ?? "") !== (entry.sourceUrl ?? "") ||
        (existing.source_branch ?? "") !== (entry.sourceBranch ?? "");
      if (contentChanged || cheapChanged) {
        libraryDb.updateLibraryDerivedColumns(
          existing.id,
          {
            name: entry.name,
            version: entry.version,
            description: entry.description,
            content: fullContent,
            name_source: entry.nameSource,
            repo_kind: entry.repoKind,
            repo_path: entry.repoPath,
            source_url: entry.sourceUrl ?? null,
            source_branch: entry.sourceBranch ?? null,
            library_state: "active",
            local_repo_path: skillDirectory(rootPath, entry.libraryPath),
          },
          { touchUpdatedAt: contentChanged },
        );
      }
      result.hits.push(existing.id);
      continue;
    }

    // Unmatched entry: try movement inheritance among candidate rows with
    // the same name and identical SKILL.md content.
    const candidates = candidateRows.filter(
      (row) =>
        row.name === entry.name &&
        !(
          row.library_root_id === entry.rootId &&
          row.library_path === entry.libraryPath
        ),
    );
    const identical = candidates.filter(
      (row) => contentHash(row.content ?? "") === entryHash,
    );
    const sameRoot = identical.filter(
      (row) => row.library_root_id === entry.rootId,
    );
    const pool = sameRoot.length > 0 ? sameRoot : identical;
    if (pool.length === 1) {
      const adopted = pool[0]!;
      matchedRowIds.add(adopted.id);
      libraryDb.updateLibraryDerivedColumns(adopted.id, {
        name: entry.name,
        version: entry.version,
        description: entry.description,
        content: fullContent,
        name_source: entry.nameSource,
        repo_kind: entry.repoKind,
        repo_path: entry.repoPath,
        source_url: entry.sourceUrl ?? null,
        source_branch: entry.sourceBranch ?? null,
        library_state: "active",
        local_repo_path: skillDirectory(rootPath, entry.libraryPath),
        library_root_id: entry.rootId,
        library_path: entry.libraryPath,
      });
      result.moved.push({
        skillId: adopted.id,
        name: adopted.name,
        fromRootId: adopted.library_root_id,
        toRootId: entry.rootId,
        fromPath: adopted.library_path,
        toPath: entry.libraryPath,
      });
      continue;
    }
    if (pool.length > 1) {
      result.ambiguous.push({
        name: entry.name,
        candidates: pool.length,
        libraryPath: entry.libraryPath,
      });
      // Fall through to a fresh row; the ambiguous originals stay missing.
    }

    const newId = crypto.randomUUID();
    libraryDb.insertLibraryRow({
      id: newId,
      name: entry.name,
      version: entry.version,
      description: entry.description,
      content: fullContent,
      name_source: entry.nameSource,
      repo_kind: entry.repoKind,
      repo_path: entry.repoPath,
      source_url: entry.sourceUrl ?? null,
      source_branch: entry.sourceBranch ?? null,
      library_root_id: entry.rootId,
      library_path: entry.libraryPath,
      library_state: "active",
      local_repo_path: skillDirectory(rootPath, entry.libraryPath),
    });
    result.created.push(newId);
  }

  // Sweep rows the scan did not confirm.
  for (const row of existingRows) {
    if (matchedRowIds.has(row.id)) continue;
    if (row.library_state === "migration-conflict") continue;
    if (unavailableRoots.has(row.library_root_id)) {
      if (row.library_state === "active") {
        libraryDb.updateLibraryDerivedColumns(row.id, {
          library_state: "unavailable",
        });
        result.markedUnavailable.push(row.id);
      }
      continue;
    }
    libraryDb.updateLibraryDerivedColumns(row.id, {
      library_state: "missing",
    });
    result.markedMissing.push(row.id);
  }

  return result;
}
