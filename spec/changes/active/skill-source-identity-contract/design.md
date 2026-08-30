# Design — Skill source identity contract

## Identity semantics (source of truth)

`skills.source_id` stores the identity of the SOURCE ENTRY a skill was
installed from. Two legal origins:

1. Authoritative catalog ids (official registry `builtin-registry:*`,
   ClawHub, marketplace-json, cloud, custom store normalization) — assigned
   by the store adapter.
2. Per-skill-exact derivations — `git-repo` (repo+branch+directory+skill
   name), `local-dir` (exact directory), `content-url` (exact URL),
   local-directory scan imports (exact path, sanctioned by the stable spec
   "复制导入必须立即持久化基于确切本地目录的 source_id").

The synthesized installed-source candidate (renderer,
`buildInstalledSkillSourceCandidate`) computes a fallback identity purely for
candidate matching and operation coalescing. When the installed row lacks
branch/directory/canonical path and its `source_url` is a repository root,
that identity is repo-level, not per-skill — several rows derive the same
value. Persisting it into the unique `source_id` column is the defect.

## Mechanism

### Shared contract

`packages/shared/types/skill.ts`: add optional
`source_id_ephemeral?: boolean` to `RegistrySkill`. The flag means: "this
`source_id` was computed for matching only; never write it to the database."
It must survive the IPC boundary (structured clone) so the main-process
lifecycle can see it; it is a plain boolean field, so no validation change is
required beyond tolerance.

### Renderer

- `skill-source-update-workflow.ts` — `buildInstalledSkillSourceCandidate`:
  set `source_id_ephemeral: true` only in the computed branch
  (`!skill.source_id`).
- `buildRegistrySourceMetadata`: omit the `source_id` key when the flag is
  set (`hasRegistrySourceMetadataChanged` therefore ignores it too).
- `skill-source-update-remote.ts` — `buildRegistrySkillUpdateParams`:
  `source_id: registrySkill.source_id_ephemeral ? undefined :
  registrySkill.source_id` (undefined = untouched column in
  `SkillDB.update`).
- Normalize steps that REPLACE the id
  (`normalizeGitRemoteRegistrySkill`, `normalizeLocalRemoteRegistrySkill`,
  `normalizeMarketplaceRemoteRegistrySkill` in
  `skill-store-persistence.ts`; `ensureRegistrySkillSourceId` in
  `skill-source-update-workflow.ts`): explicitly set
  `source_id_ephemeral: undefined` alongside the new `source_id`.

### Main process

- `skill-package-lifecycle-desktop.ts` — `deriveSourceId`: treat
  `request.registrySkill.source_id` as absent when
  `source_id_ephemeral` is true, and fall through to
  `buildSkillSourceId` over the request source fields. For `remote-git`,
  `resolveRegistrySkillGitPackage` already fills the skill-name
  discriminator from `install_name`/`name`/`slug`, so the derived identity is
  per-skill and `buildStoreUpdateSkillData`/`buildStoreInstallSkillData` keep
  persisting it. No change to `package-operation.ts` builders.

### Startup repair (packages/core)

New module `packages/core/src/skill-source-identity-repair.ts`:

```ts
repairSkillSourceIdentities(db: DatabaseAdapter.Database): {
  scanned: number; repaired: number;
}
```

- Single SELECT over `skills WHERE source_id IS NOT NULL AND source_id <> ''
  AND (source_url LIKE 'http://%' OR source_url LIKE 'https://%')`.
- Row matches the poison predicate when `source_branch`, `source_directory`,
  `canonical_skill_path` are empty and
  `source_id === buildSkillSourceId({ sourceType: "installed-source",
  sourceUrl })`.
- Matching ids are nulled inside one transaction with parameterized updates.
- Idempotent by construction (nulled rows no longer match); cheap enough to
  run every startup without a marker file.
- Wired in `apps/desktop/src/main/database/index.ts` `initDatabase()` after
  the existing reconciliation hooks, inside the same try block so a failure
  fails startup loudly (consistent with neighboring hooks).

## Verification plan

- `packages/core/tests/skill-source-identity-repair.test.ts` — real SQLite
  (`DatabaseAdapter(":memory:")` + `SCHEMA`): poison repaired, sibling and
  healthy rows untouched, local-path identities kept, idempotence, unicode
  URL round-trip.
- `apps/desktop/tests/unit/stores/skill-store-source-checks.test.ts` (or a
  sibling file) — ephemeral flag on the synthesized candidate; metadata
  refresh omits `source_id`; normalize steps clear the flag.
- `apps/desktop/tests/unit/main/skill-package-lifecycle-source-identity.test.ts`
  (new) — lifecycle update with an ephemeral candidate on a
  poisoned-sibling database: update finalizes with the derived identity; the
  poisoned row stays intact; no `Skill source already exists`.

## Traceability

- FR-SRC-001 → renderer flag + persistence guards + lifecycle derivation →
  renderer store tests + lifecycle test → T1-T4.
- FR-SRC-002 → core repair module + desktop hook → core repair test → T5-T6.
- FR-SRC-003 → end-to-end scenario covered by the lifecycle regression test.
