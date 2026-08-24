# Design

## DES-001: Authority-aware `getSkillsDir()`

`packages/core/src/runtime-paths.ts#getSkillsDir()` mirrors the existing
`getRulesDir()` pattern:

```ts
export function getSkillsDir(): string {
  return getRuntimeStorageContext().localAuthority === "canonical-files"
    ? path.join(getCacheDir(), "skill-containers")
    : getRuntimeStorageContext().skillsPath;
}
```

Why `cache/` and not a new `data/` subdirectory:

- The canonical graph inventory (`prompt-canonical-import.ts#verifyInventory`)
  only tolerates known prefixes under `data/`; a new `managed-skills/`
  prefix would trip `canonical graph file inventory count mismatch`.
- The stable contract (`spec/knowledge/behavior/data-recovery.md`) already
  designates cache as the disposable projection area under canonical
  authority, and `getRulesDir()` set the precedent with
  `cache/rules-workspace`.
- Containers under canonical authority are inputs to bundle publication and
  recovery, not durable truth; the bundle remains the only persistent
  authority. If the OS purges cache, hydration rebuilds workspaces from
  bundles.

Consumers stay consistent because every container-path helper derives from
`getSkillsDir()`:

- `skill-installer-repo.ts`: `getManagedContainerPathFromInstanceKey`,
  `getLocalRepoPath(ForSkillId)`, `isManagedRepoPath`, `ensureManagedVariantContainer`.
- `skill-installer-internal.ts#getSkillsDirAccessor` (temp clone roots,
  `.package-lifecycle` staging, recovery-path validation in
  `skill-package-lifecycle-desktop.ts#hasValidRecoveryPaths`).

The canonical bundle root (`canonical-skill-library.ts#bundlePath` =
`getDataDir()/skills`) is untouched and never consults `getSkillsDir()`.

## Affected Modules

| Module | Change |
| --- | --- |
| `packages/core/src/runtime-paths.ts` | `getSkillsDir()` authority branch |

## Trade-offs / Risks

- Devices that upgrade straight from a pre-authority build keep their old
  containers in `data/skills` until the authority migration runs; the
  migration already removes user containers there, and inert name-keyed
  remnants do not collide with uuid-keyed bundle paths.
- The managed platform scan root moves with the container root under
  canonical authority; the previous behavior (scanning the bundle tree) was
  accidental, not a contract.

## Verification

- TEST-001 (core unit): `getSkillsDir()` resolves to `cache/skill-containers`
  under canonical-files authority and to `skillsPath` under database-catalog.
- TEST-002 (desktop integration): full `remote-git` install lifecycle under
  a canonical-authority temp root with a local-fixture clone; asserts
  completion, clean bundle inventory, container placement, and hydrated
  `local_repo_path`. Reproduces the field failure before the fix.
