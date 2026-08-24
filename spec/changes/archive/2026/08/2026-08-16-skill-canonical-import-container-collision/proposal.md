# Proposal

## Problem

Every Git-backed Skill package import fails under `canonical-files` storage
authority with:

```
DATABASE_FINALIZE_FAILED — resource bundle contains undeclared directory: .prompthub
```

Field evidence (2026-08-16, v0.8.3): importing
`https://github.com/ZzzLc0405/photo-abstract-editorial.git` reproduces the
failure on every attempt after the clone-timeout fix let staging succeed.

Root cause (reproduced against a copy of real user data): the install
lifecycle's legacy managed-container machinery
(`skill-installer-repo.ts`) writes variant containers
(`<container>/{repo/, .prompthub/}`) rooted at `getSkillsDir()`, which under
the current layout is `data/skills`. Since the 2026-08-14 canonical local
authority switch, `data/skills/<encode(skillId)>` is also the canonical
Skill resource bundle root (`canonical-skill-library.ts`). The container
write lands on the same directory the bundle occupies, `.prompthub` pollutes
the bundle tree, and the strict bundle inventory
(`resource-bundle.ts#inventoryBundle`) rejects it during
`CanonicalSkillDB.finalizePackageInstall → publishCanonicalSkill`. The
mutation then rolls back and the import fails.

The intended boundary is already documented: "bundle 是唯一持久权威，
`cache/skill-workspaces` 是可丢弃投影" (`spec/knowledge/behavior/data-recovery.md`),
and `getRulesDir()` already applies the authority-aware pattern
(`cache/rules-workspace` under canonical authority). Skills never received
the same treatment.

## Scope

- Make `getSkillsDir()` authority-aware: under `canonical-files` the legacy
  managed-container root moves to `cache/skill-containers`; under
  `database-catalog` (and legacy layouts) the existing `skillsPath` stays.
- All container-path helpers, recovery-path validation, and managed-path
  checks continue to derive from `getSkillsDir()`, so they follow the
  redirect automatically.

## Non-Goals

- No change to the canonical bundle layout, inventory strictness, or
  `cache/skill-workspaces` hydration.
- No migration of pre-authority container remnants in `data/skills`
  (the 2026-08-14 authority migration already removed user containers there).
- No redesign of the install lifecycle's container usage; it remains the
  publish source, now outside the bundle tree.

## Rollback

Single-commit revert. `cache/skill-containers` is a disposable projection;
the bundle tree is untouched by this change either way.

## Impacted User Flows

- Create Skill → Git repository import (the reported failure).
- Skill Store install/update of Git-backed packages.
- Installed-skill update checks that clone remote snapshots.
- Platform scan root for the managed "AgentsHub" source (now the container
  root instead of the bundle tree — the bundle tree never was a valid scan
  source).
