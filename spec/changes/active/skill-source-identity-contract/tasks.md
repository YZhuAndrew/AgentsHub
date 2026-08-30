# Tasks — Skill source identity contract

## T1 Shared contract

- [x] Add `source_id_ephemeral?: boolean` to `RegistrySkill`
      (`packages/shared/types/skill.ts`).

## T2 Renderer guards (FR-SRC-001)

- [x] `buildInstalledSkillSourceCandidate`: mark computed identities
      ephemeral.
- [x] `buildRegistrySourceMetadata`: skip `source_id` when ephemeral.
- [x] `buildRegistrySkillUpdateParams`: `source_id: undefined` when
      ephemeral.
- [x] Normalize steps that replace `source_id` clear the flag
      (`normalize*RemoteRegistrySkill`, `ensureRegistrySkillSourceId`).

## T3 Main-process lifecycle (FR-SRC-001)

- [x] `deriveSourceId` ignores ephemeral ids and derives from source fields.

## T4 Renderer + lifecycle tests (test-first)

- [x] Renderer test: synthesized candidate carries the flag; metadata
      refresh omits `source_id`; persisted update params carry `undefined`.
- [x] Lifecycle test: update with ephemeral candidate on a poisoned-sibling
      DB finalizes; row gets the derived identity; poisoned row intact.

## T5 Startup repair (FR-SRC-002)

- [x] `packages/core/src/skill-source-identity-repair.ts` with real-SQLite
      tests (poison repaired, healthy/local-path rows untouched,
      idempotence, unicode URL).
- [x] Hook into desktop `initDatabase()`.

## T6 Verification

- [x] Targeted suites green (core repair, renderer stores, desktop main).
- [x] Full desktop suite + lint green.
- [x] Manual scenario: dbs-action update no longer fails after startup
      repair (user data copy or live app).

## T7 Converge

- [x] `implementation.md` filled; stable doc
      `spec/knowledge/behavior/skills.md` §2.1 synced with the persistence
      prohibition.
