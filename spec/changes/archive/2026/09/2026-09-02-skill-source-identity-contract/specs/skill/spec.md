# Spec Delta — Skills / Source Identity

## Modified Requirements

### FR-SRC-001: Synthetic identities are never persisted

- The installed-source registry candidate synthesized by
  `buildInstalledSkillSourceCandidate` MUST mark its computed `source_id` as
  ephemeral (`source_id_ephemeral: true`) whenever the identity was computed
  rather than read from the installed row.
- Source metadata refresh (`buildRegistrySourceMetadata`) and store-update
  metadata (`buildRegistrySkillUpdateParams`) MUST NOT write `source_id` into
  the database when the candidate identity is ephemeral. Other source fields
  (`source_url`, `content_url`, `source_label`, `source_branch`,
  `source_directory`, `canonical_skill_path`, `registry_slug`) continue to
  reconcile as before.
- The main-process package lifecycle (`deriveSourceId`) MUST ignore an
  ephemeral `registrySkill.source_id` and derive the operation identity from
  the exact source fields instead. For `remote-git` the derivation includes
  the skill name discriminator, so the resulting identity is per-skill and
  remains persistable.
- Any normalization step that REPLACES `source_id` with a persistable
  identity (`normalizeGitRemoteRegistrySkill`,
  `normalizeLocalRemoteRegistrySkill`,
  `normalizeMarketplaceRemoteRegistrySkill`, `ensureRegistrySkillSourceId`)
  MUST clear `source_id_ephemeral`.

#### Scenarios

- Given two installed skills sharing one repository-root `source_url` with no
  branch/directory/canonical path, when both run up-to-date refreshes, then
  at most one row may hold a persisted `source_id` and no refresh fails.
- Given an installed skill with no stored `source_id`, when its synthesized
  candidate flows into a package update request, then the persisted row
  `source_id` is derived from exact source fields (including the skill-name
  discriminator), not from the ephemeral repo-level hash.
- Given a candidate whose identity came from the installed row, when a
  refresh runs, then behavior is unchanged (the stored id may be rewritten
  verbatim).

### FR-SRC-002: Startup repair of legacy repo-level identities

- `packages/core` MUST provide an idempotent repair that nulls `source_id`
  for rows where ALL of the following hold:
  - `source_url` starts with `http://` or `https://`;
  - `source_branch`, `source_directory`, and `canonical_skill_path` are all
    empty;
  - the stored `source_id` equals
    `buildSkillSourceId({ sourceType: "installed-source", sourceUrl })` of
    that row's own `source_url`.
- The repair MUST NOT touch rows whose identity comes from an exact local
  directory path, a catalog entry, or a discriminated derivation.
- The desktop MUST run the repair once during database initialization,
  alongside the existing canonical/repo reconciliation hooks.

#### Scenarios

- Given the legacy poisoned row (dbs-xhs-title shape) and its unstamped
  sibling (dbs-action shape), when the app starts, then the poisoned row's
  `source_id` becomes NULL and the sibling remains untouched.
- Given a scan-imported row whose `source_id` is the identity of an exact
  local directory, when the repair runs, then the row is unchanged.
- Given a healthy catalog row, when the repair runs, then the row is
  unchanged; running the repair twice performs no second repair.

### FR-SRC-003: Sibling skills stay independently updatable

- After FR-SRC-001 and FR-SRC-002, a package update of any sibling from a
  multi-skill repository MUST complete without the `Skill source already
  exists` error, through both the plain update IPC path and the package
  lifecycle path.

#### Scenarios

- Given the repaired database from FR-SRC-002, when the lifecycle applies an
  update to the sibling, then the update finalizes with the derived
  per-skill identity and the previously poisoned row stays intact.
