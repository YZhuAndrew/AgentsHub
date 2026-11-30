import crypto from "node:crypto";

import {
  computeSkillPackageFingerprintV1Sync,
} from "@agentshub/shared/utils/skill-source-update";
import type {
  Skill,
  SkillDistributionGuardResult,
  SkillDistributionReviewRequest,
  SkillSafetyFinding,
  SkillSafetyReport,
} from "@agentshub/shared/types";

import {
  scanSkillSafetyPreflight,
  type SkillSafetyPreflightReport,
} from "./skill-safety-scan";
import {
  getSkillLibraryDb,
} from "./skill-library-resolve";

export { setSkillLibraryDbAccessor } from "./skill-library-resolve";
import { readLocalRepoFileBuffersByPath } from "./skill-installer-repo";

const APPROVED_FINGERPRINTS_KEY = "skillDistributionApprovedFingerprints";
const APPROVED_FINGERPRINTS_LIMIT = 200;

const SCORE_BY_LEVEL: Record<string, number> = {
  safe: 100,
  warn: 60,
  "high-risk": 30,
  blocked: 0,
};

export interface SkillDistributionApproval {
  /** Transient approval bound to the current content fingerprint. */
  fingerprint?: string;
  /** Caller asserts the skill's source is on the trusted-source list. */
  trustedSource?: boolean;
}

export interface SkillDistributionGuardDeps {
  preflight?: (input: {
    localRepoPath?: string;
    content?: string;
    fallbackToPreflight: true;
  }) => Promise<SkillSafetyPreflightReport>;
  now?: () => number;
}

function readApprovedFingerprints(): string[] {
  const db = getSkillLibraryDb();
  if (!db) return [];
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(APPROVED_FINGERPRINTS_KEY) as { value: string } | undefined;
  if (!row) return [];
  try {
    const parsed: unknown = JSON.parse(row.value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** Persist one approved fingerprint; prunes to a bounded FIFO list. */
export function approveSkillDistributionFingerprint(fingerprint: string): void {
  const db = getSkillLibraryDb();
  if (!db) return;
  const approved = readApprovedFingerprints().filter(
    (item) => item !== fingerprint,
  );
  approved.push(fingerprint);
  while (approved.length > APPROVED_FINGERPRINTS_LIMIT) approved.shift();
  db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    APPROVED_FINGERPRINTS_KEY,
    JSON.stringify(approved),
  );
}

async function contentFingerprint(
  skill: Skill,
  repoPath: string | null,
): Promise<string> {
  if (repoPath) {
    try {
      // Same primitives as the deploy dirty-target guard so both gates see
      // identical fingerprint values for identical content.
      // 与部署脏目标守卫同一套原语，确保相同内容得到相同指纹。
      const entries = await readLocalRepoFileBuffersByPath(repoPath);
      return computeSkillPackageFingerprintV1Sync(entries).fingerprint;
    } catch {
      // Unreadable directory: fall back to the content hash below.
    }
  }
  return crypto
    .createHash("sha256")
    .update(skill.content ?? "", "utf8")
    .digest("hex");
}

function toFullReport(
  preflight: SkillSafetyPreflightReport,
): SkillSafetyReport {
  return {
    ...preflight,
    scanMethod: "preflight",
    score: SCORE_BY_LEVEL[preflight.level] ?? 50,
  };
}

/**
 * Distribution gate: decide whether a skill may be installed to a platform.
 * Blocked content always refuses (no bypass); high-risk content requires an
 * approval bound to the current content fingerprint — a persisted list
 * entry, a transient approval from the review dialog, or a trusted source.
 * 分发门禁：判定技能能否安装到平台。阻断内容一律拒绝（无旁路）；高风险
 * 内容需要绑定当前内容指纹的批准——持久化列表、复核对话框的临时批准或
 * 受信任来源三者之一。
 */
export async function assertDistributable(
  db: import("@agentshub/db").SkillDB,
  skill: Skill,
  repoPath: string | null,
  approval?: SkillDistributionApproval,
  deps: SkillDistributionGuardDeps = {},
): Promise<SkillDistributionGuardResult> {
  const fingerprint = await contentFingerprint(skill, repoPath);

  // A persisted blocked verdict refuses unconditionally — cheapest check
  // first, and no scan can overturn it here.
  // 持久化的阻断判定无条件拒绝——最便宜的检查优先，且任何扫描都不能在这里
  // 推翻它。
  if (skill.safetyReport?.level === "blocked") {
    return {
      action: "block",
      fingerprint,
      level: "blocked",
      summary: skill.safetyReport.summary,
      findings: skill.safetyReport.findings,
      scannedAt: skill.safetyReport.scannedAt,
    };
  }

  const preflight = await (deps.preflight
    ? deps.preflight({
        localRepoPath: repoPath ?? undefined,
        content: skill.content ?? undefined,
        fallbackToPreflight: true,
      })
    : scanSkillSafetyPreflight({
        localRepoPath: repoPath ?? undefined,
        content: skill.content ?? undefined,
        fallbackToPreflight: true,
      }));

  void db;
  void deps.now;

  if (preflight.recommendedAction === "block") {
    return {
      action: "block",
      fingerprint,
      level: "blocked",
      summary: preflight.summary,
      findings: preflight.findings,
      scannedAt: preflight.scannedAt,
    };
  }

  if (preflight.recommendedAction === "allow") {
    const updated = db.update(skill.id, {
      safetyReport: toFullReport(preflight),
    });
    void updated;
    return { action: "allow", fingerprint, scannedNow: true };
  }

  const approved = readApprovedFingerprints();
  if (
    approval?.trustedSource ||
    approved.includes(fingerprint) ||
    approval?.fingerprint === fingerprint
  ) {
    const updated = db.update(skill.id, {
      safetyReport: toFullReport(preflight),
    });
    void updated;
    return { action: "allow", fingerprint, scannedNow: true };
  }

  return {
    action: "review",
    fingerprint,
    level: preflight.level,
    summary: preflight.summary,
    findings: preflight.findings,
    scannedAt: preflight.scannedAt,
    reason: approved.length > 0 ? "approval-stale" : "unapproved",
  };
}

/** Review-required signal with the payload the renderer needs to confirm. */
export class SkillDistributionReviewRequired extends Error {
  override name = "SkillDistributionReviewRequired";
  readonly review: SkillDistributionReviewRequest;

  constructor(review: SkillDistributionReviewRequest) {
    super(
      `Distribution requires safety review: ${review.summary}`,
    );
    this.review = review;
  }
}

/** Blocked content refuses distribution regardless of approvals. */
export class SkillDistributionBlocked extends Error {
  override name = "SkillDistributionBlocked";
  readonly summary: string;
  readonly findings: SkillSafetyFinding[];

  constructor(summary: string, findings: SkillSafetyFinding[]) {
    super(`Distribution blocked by safety scan: ${summary}`);
    this.summary = summary;
    this.findings = findings;
  }
}

export interface SkillDistributionApprovalOptions {
  distributionApproval?: {
    fingerprint?: unknown;
    trustedSource?: unknown;
  };
}

/** Parse and validate the approval section of install options. */
export function parseDistributionApproval(
  options: unknown,
): SkillDistributionApproval {
  if (
    typeof options !== "object" ||
    options === null ||
    Array.isArray(options)
  ) {
    return {};
  }
  const raw = (options as SkillDistributionApprovalOptions)
    .distributionApproval;
  if (typeof raw !== "object" || raw === null) return {};
  const approval: SkillDistributionApproval = {};
  if (typeof raw.fingerprint === "string" && raw.fingerprint.trim()) {
    approval.fingerprint = raw.fingerprint;
  }
  if (raw.trustedSource === true) approval.trustedSource = true;
  return approval;
}

const scheduledScans = new Map<string, Promise<void>>();

/**
 * Single-flight background preflight for one skill: persist the report and
 * leave the verdict to the distribution gate at install time. Failures are
 * logged, never thrown — scanning is advisory until distribution.
 * 单技能单飞行后台预检：仅持久化报告，裁决留给分发时的门禁。失败仅记日志，
 * 不抛出——扫描在分发前只是建议性的。
 */
export function scheduleSafetyScan(
  db: import("@agentshub/db").Database,
  skillId: string,
  repoPath: string | null,
  content: string,
  deps: Pick<SkillDistributionGuardDeps, "preflight"> = {},
): void {
  const existing = scheduledScans.get(skillId);
  if (existing) return;
  const run = (async () => {
    try {
      const report = await (deps.preflight
        ? deps.preflight({
            localRepoPath: repoPath ?? undefined,
            content,
            fallbackToPreflight: true,
          })
        : scanSkillSafetyPreflight({
            localRepoPath: repoPath ?? undefined,
            content,
            fallbackToPreflight: true,
          }));
      db.run(
        "UPDATE skills SET safety_report = ?, safety_level = ?, safety_scanned_at = ? WHERE id = ?",
        JSON.stringify(toFullReport(report)),
        report.level,
        report.scannedAt,
        skillId,
      );
    } catch (error) {
      console.error(`Background safety scan failed for ${skillId}:`, error);
    } finally {
      scheduledScans.delete(skillId);
    }
  })();
  scheduledScans.set(skillId, run);
}
