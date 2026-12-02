import type {
  RegistrySkill,
  RegistrySkillInstallOptions,
  RegistrySkillInstallResult,
  SkillPackageFileInput,
  SkillPackageSnapshot,
  SkillPackageOperationKind,
  SkillPackageOperationRequest,
  Skill,
  SkillStoreSource,
} from "@agentshub/shared/types";
import {
  computeSkillContentHash,
  findInstalledRegistrySkill,
  getRegistrySkillUpdateStatus,
  type RegistrySkillUpdateCheck,
} from "../../services/skill-store-update";
import {
  normalizeGitStoreSourceInput,
  validateStoreSourceInput,
  isSkillBoundToGitStoreSource,
} from "../../services/skill-store-source";
import { normalizeSkill } from "../../services/skill-normalize";
import {
  getCloudSkillMarkdown,
  getCloudStorePackage,
  isCloudRegistrySkill,
  normalizeSkillStoreSourceIdForRuntime,
} from "../../services/cloud-store";
import {
  buildSkillPackageOperationSource,
  resolveSkillPackageOperationResult,
  runTrustedSkillPackageOperation,
} from "../../services/skill-package-operation";
import {
  getRegistrySkillSafetySourceContext,
  resolveSkillSafetyScanMode,
  type SkillSafetySourceContext,
} from "../../services/skill-safety-policy";
import { computeSkillPackageFingerprintV1Sync } from "@agentshub/shared/utils/skill-source-update";
import { parseSkillMd } from "@agentshub/core/skills/skill-frontmatter";
import type {
  SkillLibraryFastForwardResult,
  SkillLibraryGitStatusPayload,
} from "@agentshub/shared/types";
import { createTextSkillPackageSnapshot } from "../../services/skill-package-snapshot";
import {
  deriveLibraryGitCheckStatus,
  isLibraryGitSkill,
} from "../../services/skill-library-git-update";
import {
  getErrorMessage,
  getSafetyScanAIConfig,
  hasMeaningfulSkillBody,
} from "./skill-store-domain";
import { useSettingsStore } from "../settings.store";
import {
  findInstalledSkillSourceCandidate,
  findRegistrySkillCandidateByKey,
  getLinkedLocalRemoteUpdateBlock,
  getSkillSourceStaleTargets,
  isDeferredSourceUpdateStatus,
  loadBuiltinSkillRegistry,
  clearSourceErrorAfterSuccessfulCheck,
  recordSourceUnavailableCheck,
  refreshRegistrySkillBaselineIfNeeded,
  resolveRegistrySkillContent,
  resolveRegistrySkillPackageSnapshot,
  resolveRemoteRegistryDirectoryFingerprint,
} from "./skill-source-update-workflow";
import type {
  RegistrySkillUpdateResult,
  SkillBatchUpdateItemResult,
  SkillRegistrySlice,
  SkillStoreGet,
  SkillStoreSet,
} from "./skill-store-types";

/** Generate a client-side correlation id for one batch update item. */
function generateBatchUpdateRequestId(): string {
  return `skill-batch-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

function replaceRegistrySkillDirectoryFingerprint(
  skill: RegistrySkill,
  directoryFingerprint: string,
): RegistrySkill {
  return { ...skill, directory_fingerprint: directoryFingerprint };
}

function applyResolvedPackageDirectory(
  skill: RegistrySkill,
  snapshot: SkillPackageSnapshot,
): RegistrySkill {
  const resolvedDirectory = snapshot.resolvedDirectory?.trim();
  if (!resolvedDirectory) return skill;
  const canonicalSkillPath =
    resolvedDirectory === "."
      ? "SKILL.md"
      : `${resolvedDirectory.replace(/\/+$/u, "")}/SKILL.md`;
  return {
    ...skill,
    source_directory: resolvedDirectory,
    canonical_skill_path: canonicalSkillPath,
  };
}

/**
 * The version an update will actually write is the remote SKILL.md
 * frontmatter version, so the check's target version must come from the
 * fetched content rather than a (possibly stale or placeholder) registry
 * listing. Returns undefined when the remote carries no version.
 */
function extractRemoteFrontmatterVersion(
  content: string | undefined,
): string | undefined {
  if (!content) return undefined;
  const version = parseSkillMd(content)?.frontmatter.version?.trim();
  return version ? version : undefined;
}

async function resolveRegistrySkillRemoteState(
  registrySkill: RegistrySkill,
  installedSkill: Skill | null,
  requestId?: string,
): Promise<{
  registrySkill: RegistrySkill;
  remoteContent: string;
  remotePackageSnapshot: SkillPackageSnapshot;
}> {
  const packageSnapshot = await resolveRegistrySkillPackageSnapshot(
    registrySkill,
    requestId,
  );
  if (packageSnapshot) {
    const resolvedRegistrySkill = applyResolvedPackageDirectory(
      registrySkill,
      packageSnapshot,
    );
    const frontmatterVersion = extractRemoteFrontmatterVersion(
      packageSnapshot.content,
    );
    return {
      registrySkill: replaceRegistrySkillDirectoryFingerprint(
        {
          ...resolvedRegistrySkill,
          ...(frontmatterVersion ? { version: frontmatterVersion } : {}),
        },
        packageSnapshot.directoryFingerprint,
      ),
      remoteContent: packageSnapshot.content,
      remotePackageSnapshot: packageSnapshot,
    };
  }
  const cloudPackage = isCloudRegistrySkill(registrySkill)
    ? await getCloudStorePackage(registrySkill)
    : null;
  const remoteContent = cloudPackage
    ? getCloudSkillMarkdown(cloudPackage)
    : await resolveRegistrySkillContent(registrySkill);
  const remoteContentHash = await computeSkillContentHash(remoteContent);
  const directoryFingerprint = cloudPackage
    ? computeSkillPackageFingerprintV1Sync(
        cloudPackage.package.files.map((file) => ({
          path: file.path,
          content: file.content,
        })),
      ).fingerprint
    : await resolveRemoteRegistryDirectoryFingerprint(registrySkill, {
        remoteContentHash,
        installedSkill,
        requestId,
      });
  const remotePackageSnapshot = await createTextSkillPackageSnapshot({
    files: cloudPackage
      ? cloudPackage.package.files
      : [{ path: "SKILL.md", content: remoteContent }],
    directoryFingerprint,
    scope: cloudPackage ? "package" : "skill-md",
  });
  const frontmatterVersion = extractRemoteFrontmatterVersion(remoteContent);
  return {
    registrySkill: {
      ...replaceRegistrySkillDirectoryFingerprint(
        registrySkill,
        directoryFingerprint,
      ),
      ...(frontmatterVersion ? { version: frontmatterVersion } : {}),
      ...(cloudPackage?.release.versionLabel
        ? { version: cloudPackage.release.versionLabel }
        : {}),
    },
    remoteContent,
    remotePackageSnapshot,
  };
}

async function resolveInstalledSkillPackageSnapshot(
  installedSkill: Skill | null,
): Promise<SkillPackageSnapshot | undefined> {
  if (!installedSkill) return undefined;
  if (installedSkill.local_repo_path?.trim()) {
    return window.api.skill.getLocalPackageSnapshot(
      installedSkill.local_repo_path.trim(),
    );
  }
  const content = installedSkill.content ?? installedSkill.instructions ?? "";
  const directoryFingerprint =
    installedSkill.directory_fingerprint ||
    installedSkill.installed_directory_fingerprint ||
    (await computeSkillContentHash(content));
  return createTextSkillPackageSnapshot({
    files: [{ path: "SKILL.md", content }],
    directoryFingerprint,
    scope: "package",
  });
}

async function finalizeRegistryUpdateCheck(
  get: SkillStoreGet,
  installedSkill: Skill | null,
  registrySkill: RegistrySkill,
  remoteContent: string,
  remotePackageSnapshot: SkillPackageSnapshot,
) {
  const staleTargets = installedSkill
    ? getSkillSourceStaleTargets(get(), installedSkill)
    : [];
  const localPackageSnapshot =
    await resolveInstalledSkillPackageSnapshot(installedSkill);
  const check = await getRegistrySkillUpdateStatus(
    installedSkill,
    registrySkill,
    remoteContent,
    {
      staleTargets,
      localPackageSnapshot,
      remotePackageSnapshot,
    },
  );
  const refreshedSkill = await refreshRegistrySkillBaselineIfNeeded(
    check,
    get().updateSkill,
  );
  if (!refreshedSkill) {
    await clearSourceErrorAfterSuccessfulCheck(check, get().updateSkill);
  }
  return check;
}

async function recordUnavailableRegistryCheck(
  get: SkillStoreGet,
  registrySkill: RegistrySkill,
  installedSkill: Skill | null,
  error: unknown,
) {
  return recordSourceUnavailableCheck({
    registrySkill,
    installedSkill,
    error,
    updateSkill: get().updateSkill,
    staleTargets: installedSkill
      ? getSkillSourceStaleTargets(get(), installedSkill)
      : [],
  });
}

/** Minimal registry candidate for library skills without a source identity. */
function buildLibraryGitFallbackCandidate(skill: Skill): RegistrySkill {
  return {
    slug: skill.registry_slug || skill.name,
    name: skill.name,
    install_name: skill.name,
    description: skill.description ?? "",
    category: "general",
    author: skill.author ?? "",
    source_url: skill.source_url ?? "",
    tags: skill.tags ?? [],
    version: skill.version ?? "",
    content: skill.content ?? "",
  };
}

/**
 * Library git skills check updates through the fetch channel: the directory
 * is the source of truth, so no registry clone comparison ever runs.
 * 库 git 技能经 fetch 通道检查更新：目录即真相，注册表克隆比对不再运行。
 */
async function buildLibraryGitUpdateCheck(
  get: SkillStoreGet,
  installedSkill: Skill,
): Promise<RegistrySkillUpdateCheck> {
  const payload = (await window.api.skill.library.gitFetch(
    installedSkill.id,
  )) as SkillLibraryGitStatusPayload | null;
  const { status, fetchDetail } = deriveLibraryGitCheckStatus(payload);
  const registrySkill =
    findInstalledSkillSourceCandidate(get(), installedSkill) ??
    buildLibraryGitFallbackCandidate(installedSkill);
  return {
    status,
    skillId: installedSkill.id,
    ...(fetchDetail ? { sourceError: fetchDetail } : {}),
    installedSkill,
    registrySkill,
    remoteHash: payload?.state?.headCommit ?? "",
    remoteContent: "",
    localModified: (payload?.state?.dirtyCount ?? 0) > 0,
    remoteChanged: (payload?.state?.behind ?? 0) > 0,
    shouldInitializeBaseline: false,
    hasStaleTargets: false,
  };
}

/**
 * Apply a library git update as an ff-only merge through the update channel.
 * Refusals surface as check statuses so every surface (detail dialog, batch
 * dialog) shows the same vocabulary.
 * 库 git 更新经更新通道做 ff-only 合并。拒绝结果映射为检查状态，详情对话框
 * 与批量对话框共享同一套语义。
 */
async function applyLibraryGitUpdate(
  set: SkillStoreSet,
  get: SkillStoreGet,
  skillId: string,
): Promise<RegistrySkillUpdateResult | null> {
  const skill = get().skills.find((item) => item.id === skillId);
  if (!skill || !isLibraryGitSkill(skill)) return null;
  const check = await buildLibraryGitUpdateCheck(get, skill);
  const payload = (await window.api.skill.library.gitFastForward(
    skillId,
  )) as SkillLibraryFastForwardResult | null;
  const status = payload?.status;
  if (status === "updated") {
    const refreshed = await get().syncSkillFromRepo(skillId);
    dropAppliedSkillUpdateStatus(set, get, check);
    return {
      status: "updated",
      skill: refreshed ?? { ...skill },
      check,
    };
  }
  if (status === "up-to-date") return { status: "up-to-date", check };
  if (status === "local-changes-conflict") {
    return { status: "local-modified", check };
  }
  if (status === "diverged" || status === "not-fast-forward") {
    return { status: "conflict", check };
  }
  return { status: "source-unavailable", check };
}

async function getRegistrySkillUpdateCheck(
  get: SkillStoreGet,
  registrySkill: RegistrySkill,
): Promise<RegistrySkillUpdateCheck> {
  let installedSkill = findInstalledRegistrySkill(get().skills, registrySkill);
  try {
    const remote = await resolveRegistrySkillRemoteState(
      registrySkill,
      installedSkill,
    );
    installedSkill = findInstalledRegistrySkill(
      get().skills,
      remote.registrySkill,
    );
    return finalizeRegistryUpdateCheck(
      get,
      installedSkill,
      remote.registrySkill,
      remote.remoteContent,
      remote.remotePackageSnapshot,
    );
  } catch (error) {
    return recordUnavailableRegistryCheck(
      get,
      registrySkill,
      installedSkill,
      error,
    );
  }
}

/**
 * Short-TTL reuse of installed-source update checks. Reaching the "use
 * source version" confirmation re-ran the full remote resolution (a fresh
 * repository clone per apply) even though the review dialog was rendered
 * from a check made seconds earlier. Entries are invalidated by the skill's
 * `updated_at` (any local write re-stamps it) so a reused check can never
 * paper over local changes that happened after the reviewed diff.
 */
export const INSTALLED_SOURCE_CHECK_REUSE_TTL_MS = 120_000;

interface InstalledSourceCheckCacheEntry {
  check: RegistrySkillUpdateCheck;
  localUpdatedAt: number;
  cachedAt: number;
}

const installedSourceCheckCache = new Map<
  string,
  InstalledSourceCheckCacheEntry
>();

/** Test hook: drop every cached installed-source check. */
export function resetInstalledSourceCheckCacheForTests(): void {
  installedSourceCheckCache.clear();
}

/** Test hook: number of skills holding a cached check. */
export function getInstalledSourceCheckCacheSizeForTests(): number {
  return installedSourceCheckCache.size;
}

function rememberInstalledSourceCheck(
  installedSkill: Skill,
  check: RegistrySkillUpdateCheck,
): void {
  installedSourceCheckCache.set(installedSkill.id, {
    check,
    localUpdatedAt: installedSkill.updated_at,
    cachedAt: Date.now(),
  });
}

function readCachedInstalledSourceCheck(
  get: SkillStoreGet,
  skillId: string,
): RegistrySkillUpdateCheck | null {
  const skill = get().skills.find((item) => item.id === skillId);
  const entry = skill ? installedSourceCheckCache.get(skillId) : undefined;
  if (!skill || !entry) return null;
  const expired =
    Date.now() - entry.cachedAt > INSTALLED_SOURCE_CHECK_REUSE_TTL_MS;
  if (expired || entry.localUpdatedAt !== skill.updated_at) {
    installedSourceCheckCache.delete(skillId);
    return null;
  }
  return entry.check;
}

async function getInstalledSkillSourceUpdateCheck(
  get: SkillStoreGet,
  skillId: string,
  requestId?: string,
): Promise<RegistrySkillUpdateCheck | null> {
  let installedSkill = get().skills.find((skill) => skill.id === skillId);
  if (!installedSkill) return null;
  if (isLibraryGitSkill(installedSkill)) {
    return buildLibraryGitUpdateCheck(get, installedSkill);
  }
  if (installedSkill.local_repo_path) {
    installedSkill =
      (await get().syncSkillFromRepo(installedSkill.id)) ?? installedSkill;
  }
  const registrySkill = findInstalledSkillSourceCandidate(
    get(),
    installedSkill,
  );
  if (!registrySkill) return null;
  try {
    const remote = await resolveRegistrySkillRemoteState(
      registrySkill,
      installedSkill,
      requestId,
    );
    const check = await finalizeRegistryUpdateCheck(
      get,
      installedSkill,
      remote.registrySkill,
      remote.remoteContent,
      remote.remotePackageSnapshot,
    );
    rememberInstalledSourceCheck(installedSkill, check);
    return check;
  } catch (error) {
    return recordUnavailableRegistryCheck(
      get,
      registrySkill,
      installedSkill,
      error,
    );
  }
}

function createRegistryLoadActions(set: SkillStoreSet) {
  return {
    loadRegistry: async () => {
      set({ isLoadingRegistry: true });
      try {
        const registrySkills = await loadBuiltinSkillRegistry();
        set({ registrySkills, isLoadingRegistry: false });
      } catch (error) {
        const message = getErrorMessage(error);
        set({ isLoadingRegistry: false, error: message });
        throw error instanceof Error ? error : new Error(message);
      }
    },
    computeRegistrySkillHash: computeSkillContentHash,
  } satisfies Pick<
    SkillRegistrySlice,
    "loadRegistry" | "computeRegistrySkillHash"
  >;
}

function createRegistryStatusActions(get: SkillStoreGet) {
  return {
    getRegistrySkillUpdateStatus: (skill) =>
      getRegistrySkillUpdateCheck(get, skill),
    getInstalledSkillSourceUpdateStatus: (skillId, options) =>
      getInstalledSkillSourceUpdateCheck(get, skillId, options?.requestId),
  } satisfies Pick<
    SkillRegistrySlice,
    "getRegistrySkillUpdateStatus" | "getInstalledSkillSourceUpdateStatus"
  >;
}

function getDeferredUpdateResult(
  check: RegistrySkillUpdateCheck,
  allowBaselineReset: boolean,
): RegistrySkillUpdateResult | null {
  if (!check.installedSkill) {
    return {
      status: isDeferredSourceUpdateStatus(check.status)
        ? check.status
        : "not-installed",
      check,
    };
  }
  if (check.status === "baseline-missing" && allowBaselineReset) return null;
  if (isDeferredSourceUpdateStatus(check.status))
    return { status: check.status, check };
  return null;
}

function updateRegistrySkillInMemory(
  set: SkillStoreSet,
  updatedSkill: Skill,
): void {
  set((state) => ({
    skills: state.skills.map((skill) =>
      skill.id === updatedSkill.id ? normalizeSkill(updatedSkill) : skill,
    ),
  }));
}

type RegistryUpdateOptions = Parameters<
  SkillRegistrySlice["updateRegistrySkill"]
>[1];

type RegistryPackageOperationInput = {
  operation: SkillPackageOperationKind;
  skillId?: string;
  registrySkill: RegistrySkill;
  content: string;
  packageFiles?: SkillPackageFileInput[];
  markAsBuiltin?: boolean;
  note?: string;
  approvedPackageFingerprint?: string;
  safetyScanMode?: RegistrySkillInstallOptions["safetyScanMode"];
  safetySourceContext: SkillSafetySourceContext;
  requestId?: string;
};

function getPackageOperationSafetyScan(
  requestedMode?: RegistrySkillInstallOptions["safetyScanMode"],
  sourceContext?: SkillSafetySourceContext,
): NonNullable<SkillPackageOperationRequest["safetyScan"]> {
  const settings = useSettingsStore.getState();
  const mode =
    requestedMode ??
    resolveSkillSafetyScanMode(
      settings,
      sourceContext ?? {
        storeId: "unattributed",
        channel: "community",
      },
    );
  if (mode === "disabled") return { mode };
  const aiConfig = getSafetyScanAIConfig(settings.aiModels);
  return aiConfig ? { mode, aiConfig } : { mode };
}

async function runRegistryPackageOperation(
  input: RegistryPackageOperationInput,
) {
  const settings = useSettingsStore.getState();
  const safetyScan = getPackageOperationSafetyScan(
    input.safetyScanMode,
    input.safetySourceContext,
  );
  const request: SkillPackageOperationRequest = {
    operation: input.operation,
    skillId: input.skillId,
    registrySkill: input.registrySkill,
    source: buildSkillPackageOperationSource(
      input.registrySkill,
      input.content,
      input.packageFiles,
    ),
    content: input.content,
    markAsBuiltin: input.markAsBuiltin,
    note: input.note,
    approvedPackageFingerprint: input.approvedPackageFingerprint,
    safetyScan,
    requestId: input.requestId,
  };
  const result = await runTrustedSkillPackageOperation(
    request,
    settings.trustedSkillUpdateSourceKeys,
  );
  return resolveSkillPackageOperationResult(result);
}

async function applyCheckedRegistryUpdate(
  set: SkillStoreSet,
  get: SkillStoreGet,
  check: RegistrySkillUpdateCheck,
  registrySkill: RegistrySkill,
  options: RegistryUpdateOptions,
  notePrefix: string,
  markAsBuiltin: boolean,
): Promise<RegistrySkillUpdateResult | null> {
  const deferred = getDeferredUpdateResult(
    check,
    options?.overwriteLocalChanges === true,
  );
  if (deferred) return deferred;
  if (check.status === "up-to-date") {
    const skill = await refreshRegistrySkillBaselineIfNeeded(
      check,
      get().updateSkill,
    );
    return { status: "up-to-date", skill, check };
  }
  const linkedLocalBlock = getLinkedLocalRemoteUpdateBlock(
    check.installedSkill!,
    check,
  );
  if (linkedLocalBlock) return linkedLocalBlock;
  if (
    (check.status === "conflict" || check.status === "local-modified") &&
    !options?.overwriteLocalChanges
  ) {
    return { status: check.status, check };
  }
  return materializeRegistryUpdate(
    set,
    get,
    check,
    registrySkill,
    options,
    notePrefix,
    markAsBuiltin,
  );
}

async function materializeRegistryUpdate(
  set: SkillStoreSet,
  get: SkillStoreGet,
  check: RegistrySkillUpdateCheck,
  registrySkill: RegistrySkill,
  options: RegistryUpdateOptions,
  notePrefix: string,
  markAsBuiltin: boolean,
): Promise<RegistrySkillUpdateResult | null> {
  let cloudInstallId: string | null = null;
  try {
    const cloudPackage = isCloudRegistrySkill(registrySkill)
      ? await resolveCloudInstallPackage(registrySkill)
      : null;
    const operationSkill = cloudPackage?.registrySkill ?? check.registrySkill;
    const operationContent = cloudPackage?.content ?? check.remoteContent;
    if (cloudPackage) {
      cloudInstallId = await createCloudInstallIntent(
        operationSkill,
        cloudPackage.releaseId,
        cloudPackage.cloudFingerprint,
        "update",
      );
      await reportCloudInstallStatus(cloudInstallId, "started");
    }
    const result = await runRegistryPackageOperation({
      operation: "update",
      skillId: check.installedSkill!.id,
      registrySkill: operationSkill,
      content: operationContent,
      packageFiles: cloudPackage?.files,
      markAsBuiltin,
      note: `${notePrefix}: ${check.installedSkill!.version || "unknown"} -> ${operationSkill.version}`,
      approvedPackageFingerprint: options?.approvedPackageFingerprint,
      safetyScanMode: options?.safetyScanMode,
      requestId: options?.requestId,
      safetySourceContext: getRegistrySkillSafetySourceContext(
        registrySkill,
        get().customStoreSources,
      ),
    });
    if (result.status === "review-required") {
      return { status: "safety-review-required", check, review: result.review };
    }
    if (result.status === "cancelled") return null;
    updateRegistrySkillInMemory(set, result.skill);
    await reportCloudInstallStatus(cloudInstallId, "succeeded");
    return { status: "updated", skill: result.skill, check };
  } catch (error) {
    await reportCloudInstallStatus(cloudInstallId, "failed", error);
    throw error;
  }
}

/**
 * Drop the skill's recorded bulk-check status once its update has been
 * applied (or a fresh check found it already up to date); the entry is stale
 * at that point and would keep "updates available" badges and the batch
 * update dialog listing a skill that no longer has an update.
 */
function dropAppliedSkillUpdateStatus(
  set: SkillStoreSet,
  get: SkillStoreGet,
  check: RegistrySkillUpdateCheck,
): void {
  const skillId = check.installedSkill?.id ?? check.skillId;
  if (!skillId || !(skillId in get().skillUpdateStatuses)) return;
  const statuses = { ...get().skillUpdateStatuses };
  delete statuses[skillId];
  set({ skillUpdateStatuses: statuses });
}

function createRegistryUpdateActions(set: SkillStoreSet, get: SkillStoreGet) {
  return {
    updateRegistrySkill: async (sourceId, options) => {
      const registrySkill = findRegistrySkillCandidateByKey(get(), sourceId);
      if (!registrySkill) return null;
      const check = await get().getRegistrySkillUpdateStatus(registrySkill);
      const result = await applyCheckedRegistryUpdate(
        set,
        get,
        check,
        registrySkill,
        options,
        "Store update",
        true,
      );
      if (result?.status === "updated" || result?.status === "up-to-date") {
        dropAppliedSkillUpdateStatus(set, get, check);
      }
      return result;
    },
    updateInstalledSkillFromSource: async (skillId, options) => {
      const currentSkill = get().skills.find((skill) => skill.id === skillId);
      if (currentSkill && isLibraryGitSkill(currentSkill)) {
        return applyLibraryGitUpdate(set, get, skillId);
      }
      const cachedCheck = readCachedInstalledSourceCheck(get, skillId);
      const check =
        cachedCheck ??
        (await get().getInstalledSkillSourceUpdateStatus(
          skillId,
          options?.requestId ? { requestId: options.requestId } : undefined,
        ));
      if (!check) return null;
      const result = await applyCheckedRegistryUpdate(
        set,
        get,
        check,
        check.registrySkill,
        options,
        "Source update",
        false,
      );
      if (result?.status === "updated") {
        installedSourceCheckCache.delete(skillId);
      }
      if (result?.status === "updated" || result?.status === "up-to-date") {
        dropAppliedSkillUpdateStatus(set, get, check);
      }
      return result;
    },
  } satisfies Pick<
    SkillRegistrySlice,
    "updateRegistrySkill" | "updateInstalledSkillFromSource"
  >;
}

/** Maximum concurrent update checks during a "check all updates" run. */
const BULK_UPDATE_CHECK_CONCURRENCY = 3;

/**
 * Run async tasks with a bounded concurrency limit. Preserves input order in
 * the results array. A task rejecting does not abort the batch; its result
 * slot holds the rejection reason wrapped via `mapResult`.
 */
async function runWithBoundedConcurrency<T, R>(
  inputs: T[],
  limit: number,
  task: (input: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (inputs.length === 0) return [];
  const effectiveLimit = Math.max(1, Math.min(limit, inputs.length));
  const results: R[] = new Array(inputs.length);
  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= inputs.length) return;
      results[index] = await task(inputs[index], index);
    }
  }
  await Promise.all(Array.from({ length: effectiveLimit }, () => worker()));
  return results;
}

function createRegistryBatchActions(set: SkillStoreSet, get: SkillStoreGet) {
  return {
    checkAllSkillUpdates: async (onProgress) => {
      if (get().isCheckingAllUpdates) {
        return { checked: 0, updated: 0, upToDate: 0, failed: 0 };
      }
      const skills = get().skills;
      // Only skills that can resolve a remote/registry source are checkable.
      const checkable = skills.filter(
        (skill) => Boolean(findInstalledSkillSourceCandidate(get(), skill)),
      );
      set({ isCheckingAllUpdates: true });
      let updated = 0;
      let upToDate = 0;
      let failed = 0;
      let completed = 0;
      try {
        const checks = await runWithBoundedConcurrency(
          checkable,
          BULK_UPDATE_CHECK_CONCURRENCY,
          async (skill) => {
            try {
              return await get().getInstalledSkillSourceUpdateStatus(skill.id);
            } catch {
              return null;
            } finally {
              completed += 1;
              onProgress?.(completed, checkable.length);
            }
          },
        );
        const statuses: Record<string, RegistrySkillUpdateCheck> = {};
        checks.forEach((check, index) => {
          const skill = checkable[index];
          if (!skill) return;
          if (check) {
            statuses[skill.id] = check;
            if (check.status === "update-available") updated += 1;
            else if (check.status === "up-to-date") upToDate += 1;
            else if (check.status === "source-unavailable") failed += 1;
          } else {
            failed += 1;
          }
        });
        set({
          skillUpdateStatuses: statuses,
          lastBulkCheckAt: Date.now(),
        });
      } finally {
        set({ isCheckingAllUpdates: false });
      }
      return {
        checked: checkable.length,
        updated,
        upToDate,
        failed,
      };
    },
    checkSourceSkillUpdates: async (sourceId) => {
      const emptySummary = { checked: 0, updated: 0, upToDate: 0, failed: 0 };
      if (get().isCheckingAllUpdates) return emptySummary;
      const source = get().customStoreSources.find(
        (item) => item.id === sourceId,
      );
      if (!source) return emptySummary;
      const boundSkills = get().skills.filter((skill) =>
        isSkillBoundToGitStoreSource(skill, source),
      );
      if (boundSkills.length === 0) return emptySummary;
      set({ isCheckingAllUpdates: true });
      let updated = 0;
      let upToDate = 0;
      let failed = 0;
      try {
        const checks = await runWithBoundedConcurrency(
          boundSkills,
          BULK_UPDATE_CHECK_CONCURRENCY,
          async (skill) => {
            try {
              return await get().getInstalledSkillSourceUpdateStatus(skill.id);
            } catch {
              return null;
            }
          },
        );
        // Merge instead of replace: a scoped check must not wipe statuses
        // that belong to skills outside this source.
        const statuses: Record<string, RegistrySkillUpdateCheck> = {
          ...get().skillUpdateStatuses,
        };
        checks.forEach((check, index) => {
          const skill = boundSkills[index];
          if (!skill) return;
          if (check) {
            statuses[skill.id] = check;
            if (check.status === "update-available") updated += 1;
            else if (check.status === "up-to-date") upToDate += 1;
            else if (check.status === "source-unavailable") failed += 1;
          } else {
            failed += 1;
          }
        });
        set({ skillUpdateStatuses: statuses, lastBulkCheckAt: Date.now() });
      } finally {
        set({ isCheckingAllUpdates: false });
      }
      return { checked: boundSkills.length, updated, upToDate, failed };
    },
    batchUpdateSelectedSkills: async (skillIds, options) => {
      const succeeded: string[] = [];
      const failed: string[] = [];
      const itemResults: SkillBatchUpdateItemResult[] = [];
      const total = skillIds.length;
      const skillNameById = new Map(
        get().skills.map((skill) => [skill.id, skill.name]),
      );
      for (let index = 0; index < total; index += 1) {
        const skillId = skillIds[index];
        const skillName = skillNameById.get(skillId);
        const requestId = generateBatchUpdateRequestId();
        options?.onProgress?.({ index, total, skillId, skillName, requestId });
        const item: SkillBatchUpdateItemResult = {
          skillId,
          skillName,
          status: "failed",
        };
        itemResults.push(item);
        // Only include overwriteLocalChanges when explicitly requested so the
        // per-item options stay minimal for default callers.
        const itemOptions: { requestId: string; overwriteLocalChanges?: boolean } =
          { requestId };
        if (options?.overwriteLocalChanges === true) {
          itemOptions.overwriteLocalChanges = true;
        }
        try {
          const result = await get().updateInstalledSkillFromSource(
            skillId,
            itemOptions,
          );
          if (result?.status === "updated") {
            succeeded.push(skillId);
            item.status = "updated";
          } else {
            failed.push(skillId);
            item.status = result?.status ?? "failed";
            if (!result) item.reason = "no update source resolved";
          }
        } catch (error) {
          failed.push(skillId);
          item.status = "failed";
          item.reason = error instanceof Error ? error.message : String(error);
        }
      }
      return { succeeded, failed, itemResults };
    },
    clearSkillUpdateStatuses: () =>
      set({ skillUpdateStatuses: {}, lastBulkCheckAt: null }),
  } satisfies Pick<
    SkillRegistrySlice,
    | "checkAllSkillUpdates"
    | "checkSourceSkillUpdates"
    | "batchUpdateSelectedSkills"
    | "clearSkillUpdateStatuses"
  >;
}

async function resolveInstallContent(
  registrySkill: RegistrySkill,
): Promise<string> {
  let content = registrySkill.content;
  try {
    content = await resolveRegistrySkillContent(registrySkill);
  } catch (error) {
    console.warn(
      `Failed to resolve latest SKILL.md for "${registrySkill.slug}", falling back to cached registry content:`,
      error,
    );
  }
  if (!hasMeaningfulSkillBody(content)) {
    throw new Error(
      `Unable to fetch the full SKILL.md for "${registrySkill.name}". The registry only has summary metadata right now, so installation was blocked to avoid creating an incomplete skill.`,
    );
  }
  return content;
}

async function resolveCloudInstallPackage(
  registrySkill: RegistrySkill,
): Promise<{
  registrySkill: RegistrySkill;
  content: string;
  releaseId: string;
  desktopFingerprint: string;
  cloudFingerprint: string;
  files: SkillPackageFileInput[];
}> {
  const packageResponse = await getCloudStorePackage(registrySkill);
  const content = getCloudSkillMarkdown(packageResponse);
  const desktopFingerprint = computeSkillPackageFingerprintV1Sync(
    packageResponse.package.files.map((file) => ({
      path: file.path,
      content: file.content,
    })),
  ).fingerprint;
  return {
    registrySkill: {
      ...registrySkill,
      version: packageResponse.release.versionLabel || registrySkill.version,
      directory_fingerprint: desktopFingerprint,
    },
    content,
    releaseId: packageResponse.release.id,
    desktopFingerprint,
    cloudFingerprint: packageResponse.release.contentFingerprint,
    files: packageResponse.package.files.map((file) => ({
      path: file.path,
      content: file.content,
    })),
  };
}

function getCloudInstallIdempotencyKey(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return `desktop-${randomUuid}`;
  return `desktop-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeCloudInstallFailure(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : "Desktop installation failed";
  return raw
    .replace(/(https?:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi, "$1[REDACTED]@")
    .replace(/([?&](?:token|secret|password|key)=[^&\s]+)/gi, "$1=[REDACTED]")
    .slice(0, 300);
}

async function createCloudInstallIntent(
  registrySkill: RegistrySkill,
  releaseId: string,
  cloudFingerprint: string,
  operation: "install" | "update",
  currentFingerprint?: string,
): Promise<string | null> {
  if (!isCloudRegistrySkill(registrySkill) || !window.api.cloud?.store)
    return null;
  const listingId = registrySkill.source_id?.slice("cloud:".length).trim();
  if (!listingId) return null;
  const result = await window.api.cloud.store.createInstallIntent({
    listingId,
    operation,
    idempotencyKey: getCloudInstallIdempotencyKey(),
    expectedReleaseId: releaseId,
    expectedFingerprint: cloudFingerprint,
    ...(currentFingerprint ? { currentFingerprint } : {}),
    target: "my-skills",
  });
  return result.install.id;
}

async function reportCloudInstallStatus(
  installId: string | null,
  status: "started" | "succeeded" | "failed",
  error?: unknown,
): Promise<void> {
  if (!installId || !window.api.cloud?.store) return;
  try {
    await window.api.cloud.store.updateInstallStatus(installId, {
      status,
      ...(status === "failed"
        ? {
            failureCode: "desktop_install_failed",
            failureSummary: sanitizeCloudInstallFailure(error),
          }
        : {}),
    });
  } catch (reportError) {
    console.warn(
      "Failed to report Cloud Store installation status:",
      reportError,
    );
  }
}

async function installRegistrySkill(
  get: SkillStoreGet,
  registrySkill: RegistrySkill,
  options?: RegistrySkillInstallOptions,
): Promise<RegistrySkillInstallResult | null> {
  let installRegistrySkill = registrySkill;
  let cloudInstallId: string | null = null;
  try {
    const cloudPackage = isCloudRegistrySkill(registrySkill)
      ? await resolveCloudInstallPackage(registrySkill)
      : null;
    if (cloudPackage) {
      installRegistrySkill = cloudPackage.registrySkill;
      cloudInstallId = await createCloudInstallIntent(
        installRegistrySkill,
        cloudPackage.releaseId,
        cloudPackage.cloudFingerprint,
        "install",
      );
    }
    await reportCloudInstallStatus(cloudInstallId, "started");
    const content =
      cloudPackage?.content ??
      (await resolveInstallContent(installRegistrySkill));
    const result = await runRegistryPackageOperation({
      operation: "install",
      registrySkill: installRegistrySkill,
      content,
      packageFiles: cloudPackage?.files,
      markAsBuiltin: true,
      approvedPackageFingerprint: options?.approvedPackageFingerprint,
      safetyScanMode: options?.safetyScanMode,
      safetySourceContext: getRegistrySkillSafetySourceContext(
        registrySkill,
        get().customStoreSources,
      ),
    });
    if (result.status === "review-required") {
      return { status: "safety-review-required", review: result.review };
    }
    if (result.status === "cancelled") return null;
    await reportCloudInstallStatus(cloudInstallId, "succeeded");
    await get().loadSkills();
    return { status: "installed", skill: result.skill };
  } catch (error) {
    await reportCloudInstallStatus(cloudInstallId, "failed", error);
    throw error;
  }
}

function createRegistryInstallActions(get: SkillStoreGet) {
  return {
    installRegistrySkill: (registrySkill, options) =>
      installRegistrySkill(get, registrySkill, options),
    installFromRegistry: (sourceId, options) => {
      const registrySkill = findRegistrySkillCandidateByKey(get(), sourceId);
      return registrySkill
        ? get().installRegistrySkill(registrySkill, options)
        : null;
    },
    uninstallRegistrySkill: async (sourceId) => {
      const registrySkill = findRegistrySkillCandidateByKey(get(), sourceId);
      const skill = registrySkill
        ? findInstalledRegistrySkill(get().skills, registrySkill)
        : get().skills.find((item) => item.source_id === sourceId);
      if (!skill) return false;
      try {
        const success = await window.api.skill.delete(skill.id);
        if (success) await get().loadSkills();
        return success;
      } catch (error) {
        console.error("Failed to uninstall registry skill:", error);
        return false;
      }
    },
  } satisfies Pick<
    SkillRegistrySlice,
    "installRegistrySkill" | "installFromRegistry" | "uninstallRegistrySkill"
  >;
}

function createRegistrySelectionActions(set: SkillStoreSet) {
  return {
    setStoreCategory: (storeCategory) => set({ storeCategory }),
    setStoreSearchQuery: (storeSearchQuery) => set({ storeSearchQuery }),
    selectRegistrySkill: (selectedRegistrySlug) =>
      set({ selectedRegistrySlug }),
    selectStoreSource: (requestedStoreSourceId) =>
      set({
        selectedStoreSourceId: normalizeSkillStoreSourceIdForRuntime(
          requestedStoreSourceId,
        ),
        selectedRegistrySlug: null,
        storeSearchQuery: "",
      }),
  } satisfies Pick<
    SkillRegistrySlice,
    | "setStoreCategory"
    | "setStoreSearchQuery"
    | "selectRegistrySkill"
    | "selectStoreSource"
  >;
}

function createRegistryMergeAction(set: SkillStoreSet) {
  return {
    upsertRegistrySkills: (incomingSkills) => {
      set((state) => {
        const registrySkills = [...state.registrySkills];
        const indexBySourceId = new Map(
          registrySkills.map((skill, index) => [skill.source_id, index]),
        );
        for (const incoming of incomingSkills) {
          const index = indexBySourceId.get(incoming.source_id);
          if (index === undefined) {
            indexBySourceId.set(incoming.source_id, registrySkills.length);
            registrySkills.push(incoming);
          } else {
            registrySkills[index] = { ...registrySkills[index], ...incoming };
          }
        }
        return { registrySkills };
      });
    },
  } satisfies Pick<SkillRegistrySlice, "upsertRegistrySkills">;
}

function createCustomSourceAddAction(set: SkillStoreSet) {
  return {
    addCustomStoreSource: (name, url, type = "marketplace-json", options) => {
      const trimmedName = name.trim();
      const gitSource =
        type === "git-repo"
          ? normalizeGitStoreSourceInput(
              url.trim(),
              options?.branch,
              options?.directory,
            )
          : null;
      const trimmedUrl = validateStoreSourceInput(url.trim(), type);
      if (!trimmedName || !trimmedUrl) return null;
      const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      set((state) => ({
        customStoreSources: [
          {
            id,
            name: trimmedName,
            type,
            url: gitSource?.url ?? trimmedUrl,
            branch: gitSource?.branch,
            directory: gitSource?.directory,
            enabled: true,
            order: state.customStoreSources.length,
            createdAt: Date.now(),
          },
          ...state.customStoreSources,
        ],
        selectedStoreSourceId:
          options?.selectAfterAdd === false
            ? state.selectedStoreSourceId
            : id,
      }));
      return id;
    },
  } satisfies Pick<SkillRegistrySlice, "addCustomStoreSource">;
}

function createCustomSourceStateActions(set: SkillStoreSet) {
  return {
    removeCustomStoreSource: (id) => {
      set((state) => {
        const remoteStoreEntries = { ...state.remoteStoreEntries };
        delete remoteStoreEntries[id];
        return {
          customStoreSources: state.customStoreSources.filter(
            (source) => source.id !== id,
          ),
          selectedStoreSourceId:
            state.selectedStoreSourceId === id
              ? "official"
              : state.selectedStoreSourceId,
          remoteStoreEntries,
        };
      });
    },
    toggleCustomStoreSource: (id) =>
      set((state) => ({
        customStoreSources: state.customStoreSources.map((source) =>
          source.id === id ? { ...source, enabled: !source.enabled } : source,
        ),
      })),
    setRemoteStoreEntry: (sourceId, entry) =>
      set((state) => ({
        remoteStoreEntries: { ...state.remoteStoreEntries, [sourceId]: entry },
      })),
  } satisfies Pick<
    SkillRegistrySlice,
    | "removeCustomStoreSource"
    | "toggleCustomStoreSource"
    | "setRemoteStoreEntry"
  >;
}

function createCustomSourceActions(set: SkillStoreSet) {
  return Object.assign(
    {},
    createCustomSourceAddAction(set),
    createCustomSourceStateActions(set),
  );
}

function filterRegistrySkills(
  registrySkills: RegistrySkill[],
  category: SkillRegistrySlice["storeCategory"],
  query: string,
): RegistrySkill[] {
  const byCategory =
    category === "all"
      ? registrySkills
      : registrySkills.filter((skill) => skill.category === category);
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return byCategory;
  return byCategory.filter(
    (skill) =>
      skill.name.toLowerCase().includes(normalizedQuery) ||
      skill.description.toLowerCase().includes(normalizedQuery) ||
      skill.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery)),
  );
}

function createRegistryQueryActions(get: SkillStoreGet) {
  return {
    getInstalledSlugs: () =>
      get()
        .skills.filter((skill) => skill.source_id)
        .map((skill) => skill.source_id!),
    getRecommendedSkills: () => {
      const state = get();
      return state.registrySkills.filter(
        (registrySkill) =>
          !findInstalledRegistrySkill(state.skills, registrySkill),
      );
    },
    getFilteredRegistrySkills: () => {
      const state = get();
      const registrySkills = filterRegistrySkills(
        state.registrySkills,
        state.storeCategory,
        state.storeSearchQuery,
      );
      return {
        installed: registrySkills.filter((skill) =>
          findInstalledRegistrySkill(state.skills, skill),
        ),
        recommended: registrySkills.filter(
          (skill) => !findInstalledRegistrySkill(state.skills, skill),
        ),
      };
    },
  } satisfies Pick<
    SkillRegistrySlice,
    "getInstalledSlugs" | "getRecommendedSkills" | "getFilteredRegistrySkills"
  >;
}

type RegistryActionKeys = Exclude<
  keyof SkillRegistrySlice,
  | "registrySkills"
  | "isLoadingRegistry"
  | "skillUpdateStatuses"
  | "isCheckingAllUpdates"
  | "lastBulkCheckAt"
  | "storeCategory"
  | "storeSearchQuery"
  | "selectedRegistrySlug"
  | "customStoreSources"
  | "selectedStoreSourceId"
  | "remoteStoreEntries"
>;

export function createSkillRegistryActions(
  set: SkillStoreSet,
  get: SkillStoreGet,
): Pick<SkillRegistrySlice, RegistryActionKeys> {
  return Object.assign(
    {},
    createRegistryLoadActions(set),
    createRegistryStatusActions(get),
    createRegistryUpdateActions(set, get),
    createRegistryBatchActions(set, get),
    createRegistryInstallActions(get),
    createRegistrySelectionActions(set),
    createRegistryMergeAction(set),
    createCustomSourceActions(set),
    createRegistryQueryActions(get),
  );
}
