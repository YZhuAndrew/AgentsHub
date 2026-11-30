# Design: skill-deploy-dirty-target-guard

## Module boundary

New file `apps/desktop/src/main/services/skill-deploy-target-guard.ts` owns the
classification decision (pure-ish: filesystem reads + fingerprint compare, no
writes). `skill-installer-platform.ts` keeps orchestration: it calls the guard
before any `fs.rm`, and persists the fingerprint after a successful deploy.
This keeps the installer file (1,091 lines) from growing and keeps the guard
unit-testable against temp dirs.

## Classification algorithm

```
inspectDeployTarget({ targetDir, canonicalDir, record? }):
  lstat(targetDir) miss                          -> absent
  broken symlink (realpath fails, e.g. ENOENT/ELOOP) -> absent
      a dead link carries nothing user-owned; prompting after every
      canonical-cache cleanup would be pure noise
  symlink:
    realpath(targetDir) === realpath(canonicalDir) -> ours-symlink
    (valid link to somewhere else)                 -> modified-copy
  real directory:
    targetFp = computeRepoDirectoryFingerprint(targetDir)
    canonicalFp = computeRepoDirectoryFingerprint(canonicalDir)
    targetFp === canonicalFp                       -> unmodified-copy
    record?.deployedFingerprint === targetFp       -> unmodified-copy
    otherwise                                      -> modified-copy
  other entry (file, etc.)                         -> modified-copy

  any unexpected error (stat/fingerprint read)    -> modified-copy
  (fail-safe: ask rather than clobber)
```

The result carries `targetPath` alongside the state so the renderer can name
the modified target without recomputing it.

`computeRepoDirectoryFingerprint` is re-implemented as
`computeDeployDirectoryFingerprint` from the same primitives
(`readLocalRepoFileBuffersByPath` + `computeSkillPackageFingerprintV1Sync`)
imported directly from `skill-installer-repo.ts` / `@agentshub/shared`, so the
guard does not pull in the `SkillInstaller` facade via `skill-repo-sync.ts`
while producing identical fingerprint values.

## Data: activation record extension

`PlatformActivationRecord` gains optional `deployedFingerprint: string`.
`parsePlatformActivationState` already keeps unknown fields (it validates only
`skillId`/`skillName`), so old state files keep working and the new field
survives round-trips without a parser change. `setPlatformActivation` takes the
fingerprint as a parameter from the install functions.

## Contract changes

- `SkillPlatformInstallResult` (shared type) gains optional
  `dirtyTarget?: { targetPath: string; targetFingerprint: string;
  canonicalFingerprint: string }`. Existing fields (`requestedMode`,
  `effectiveMode`, `fallbackReason`) unchanged; renderer treats presence of
  `dirtyTarget` as "install not performed".
- `SKILL_INSTALL_MD` and `SKILL_INSTALL_MD_SYMLINK` payloads gain an optional
  trailing `options?: { overwriteDirtyTarget?: boolean }`, validated in the
  handlers (must be `undefined` or an object; boolean field or undefined).
- preload `api/skill.ts` `installMd` / `installMdSymlink` gain the same
  optional trailing parameter.
- Cherry Studio install path goes through the same guard inside
  `skill-installer-platform.ts` before `installCherryStudioSkill`.

## Renderer flow

The four renderer deploy call sites (`use-skill-platform.ts`,
`skill-platform-sync.ts`, `SkillAgentsView.tsx`, `AgentSkillAssetPanel.tsx`)
share one helper: on `result.dirtyTarget`, show a confirm dialog (i18n key
`skill.deployDirtyTargetConfirm` with target path interpolation). Confirmed →
re-invoke with `overwriteDirtyTarget: true`; declined → surface a localized
"cancelled" notice and continue (batch flows keep processing other platforms).

## Alternatives considered

- Persist nothing and prompt on every differing copy (skills-hub style):
  rejected — every copy-mode skill update would prompt, since update makes
  canonical differ from target by definition. The `deployedFingerprint`
  record distinguishes "our update" from "external edit".
- Record fingerprints in SQLite: rejected — deployment targets live on the
  filesystem next to their activation state; a second source of truth for the
  same fact invites drift, and the activation file is already the ownership
  record per platform.

## Test strategy

- Unit (guard module, temp dirs, 100% branch): absent / ours-symlink /
  broken symlink / unmodified copy (canonical equal) / unmodified copy
  (record equal, canonical differs) / modified copy / modified copy with no
  record / non-directory target / stat error degradation.
- Unit (activation roundtrip): parse preserves `deployedFingerprint`; records
  without it stay valid.
- Handler-level: dirty result returned without force; overwrite proceeds with
  force; fingerprint persisted after success.
- Component: renderer confirm dialog appears on `dirtyTarget`, re-invokes with
  force on confirm, no re-invoke on decline.
