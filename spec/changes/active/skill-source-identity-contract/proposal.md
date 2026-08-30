# Proposal — Skill source identity contract (no synthetic source_id persistence)

## Phase And Status

- Phase: specify
- Status: in progress
- Primary requirement: `FR-SRC-001` (a synthesized installed-source identity
  must never be persisted into `skills.source_id`), `FR-SRC-002` (existing
  rows poisoned by the legacy repo-level identity must be repaired at
  startup), `FR-SRC-003` (sibling skills imported from the same multi-skill
  repository must be independently updatable).
- Exit condition: checking/updating any skill in a multi-skill repo no longer
  fails with `Skill source already exists`; the startup repair clears the
  legacy repo-level identities exactly once; suites green.

## Why

Field evidence (2026-08-30, user report, dbs-action): checking updates on a
skill imported from the multi-skill repository
`github.com/dontbesilent2025/dbskill` fails with
`skill:update → Skill source already exists: 895aa25b…895aa25b…`.

Root cause chain:

1. ~30 `dbs-*` skills were bulk-imported from one repository root URL. The
   rows carry `source_url` = repo root, no `source_branch`, no
   `source_directory`, no `canonical_skill_path`, and an empty `source_id`.
2. The renderer synthesizes an installed-source registry candidate for update
   checks (`buildInstalledSkillSourceCandidate`). With all discriminating
   fields empty, `buildSkillSourceId` collapses to
   `installed-source|<repo-url>` — the SAME hash for every sibling skill.
3. Persistence sites write the candidate's `source_id` into the DB:
   `refreshRegistrySkillBaselineIfNeeded` (up-to-date refresh via
   `skill:update`) and the main-process package lifecycle
   (`deriveSourceId` trusts `request.registrySkill.source_id` and
   `buildStoreUpdateSkillData` persists it).
4. The first sibling whose refresh/update succeeded (dbs-xhs-title) claimed
   the shared hash. Every other sibling now violates the `source_id`
   uniqueness guard and can never be updated.

The doubling visible in the reported hash (`<32-hex><32-hex>`) is the intended
output shape of `computeStableTextHash` (a 32-bit-mix fragment repeated to fill
the 64-hex format) and is not itself a defect.

## Scope

- Renderer source-candidate synthesis marks its computed identity as
  ephemeral; persistence sites skip it.
- Main-process package lifecycle ignores ephemeral identities and derives the
  operation identity from exact source fields (which include a per-skill
  discriminator for remote-git, zip, local, and content sources).
- One idempotent startup data repair in `packages/core` clears rows whose
  stored `source_id` is exactly the legacy repo-level identity of their own
  http(s) `source_url` while lacking every discriminating field.
- Shared type addition: `RegistrySkill.source_id_ephemeral?: boolean`.

## Non-goals

- No change to `buildSkillSourceId` hashing itself; the doubled-fragment
  output format stays.
- No change to authoritative catalog identities (official registry, ClawHub,
  marketplace-json, cloud) or to per-skill-exact local-directory identities
  persisted by scan imports (sanctioned by the stable spec).
- No UI copy changes; the failure path being fixed simply stops occurring.

## Risks

- Clearing a poisoned `source_id` weakens exact-match badge matching for the
  affected rows until the next successful reconciliation rebuilds source
  metadata; matching falls back to `content_url` / `source_url` per the
  stable matching priority, so the impact is bounded.
- The ephemeral flag must be cleared wherever a normalize step replaces
  `source_id` with a persistable identity, otherwise persistable ids would
  wrongly be treated as ephemeral.

## Rollback

Revert the commit; the migration only nulls derivable values and is safe to
have run (rows remain updatable; identities recompute on demand).
