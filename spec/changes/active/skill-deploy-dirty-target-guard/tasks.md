# Tasks: skill-deploy-dirty-target-guard

## T1 Guard module (test-first)

- [x] T1.1 Failing unit tests for `inspectDeployTarget` covering: absent,
      broken symlink, ours-symlink, unmodified copy (canonical equal),
      unmodified copy (record equal, canonical differs), modified copy, no
      record, non-directory target, stat-error degradation, unreadable
      target, unicode/emoji fingerprint stability.
- [x] T1.2 Implement `skill-deploy-target-guard.ts`; tests green.

## T2 Activation fingerprint bookkeeping

- [x] T2.1 Extend `PlatformActivationRecord` with optional
      `deployedFingerprint`; extend `setPlatformActivation` signature;
      roundtrip covered by pipeline tests (with and without the field; the
      tolerant parser already preserved unknown fields).
- [x] T2.2 Persist canonical fingerprint after successful deploys in both
      pipelines (symlink + copy).

## T3 Guard wiring

- [x] T3.1 Failing pipeline tests (real fs, mocked path seams): install
      pipeline returns `dirtyTarget` for modified-copy without force;
      proceeds with `overwriteDirtyTarget`; `ours-symlink` and
      `unmodified-copy` stay silent; recorded fingerprint lets a normal
      update through without prompting.
- [x] T3.2 Wire guard into the symlink pipeline (covers copy fallback and
      Cherry Studio branch) and the copy wrapper; Cherry Studio target path
      exported via `resolveCherryStudioSkillTargetDir`.
- [x] T3.3 Extend `SkillPlatformInstallResult` with `dirtyTarget`; handler +
      preload `options` parameter with `parseInstallOverwriteOptions`
      validation; tests for validator branches.

## T4 Renderer confirmation

- [x] T4.1 `useDeployDirtyOverwrite` hook + ConfirmDialog; i18n keys ×7
      locales (`deployDirtyOverwriteTitle/Message/Confirm`,
      `installDirtySkippedCount`); batch buckets in `use-skill-platform` and
      `skill-platform-sync`; dirty toasts in SkillQuickInstall,
      SkillBatchDeployDialog, SkillDetailView; agent views confirm per
      install and report skipped counts for batch loops.
- [x] T4.2 Component tests: confirm runs force install and resolves true;
      decline resolves false without touching the disk; force-install
      failure rejects to the caller; `extractDeployDirtyTarget` malformed
      payloads.

## T5 Verification

- [x] T5.1 Targeted test files green (guard 17, pipeline 7, hook+extractor
      5; updated skill-installer-platform 23, skill-platform-sync,
      skill-agents-view, skill-quick-install).
- [x] T5.2 Full desktop suite green: 682 files / 6,074 tests passed.
- [x] T5.3 `pnpm lint` green (file-size gate included).
- [x] T5.4 Update implementation.md; run spec:index.
