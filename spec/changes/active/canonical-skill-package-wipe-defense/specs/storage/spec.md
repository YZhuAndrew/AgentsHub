# Spec Delta: Canonical Skill package wipe defense (storage)

## Modified Requirements

### R1: Canonical Skill publication must never erase an existing package payload

**ADDED scenario — missing package source directory:**

- **GIVEN** a canonical Skill bundle whose manifest carries one or more
  `files/` package payloads
- **WHEN** `publishCanonicalSkill` runs with a package source path
  (`packageSourcePath` or the skill's `local_repo_path`) whose directory does
  not exist on disk
- **THEN** the publication carries over the current bundle's package payloads
  instead of publishing an empty package
- **AND** the bundle's `files/` tree and manifest package entries remain
  readable afterwards.

**ADDED scenario — emptied package source directory:**

- **GIVEN** a canonical Skill bundle whose manifest carries one or more
  `files/` package payloads
- **WHEN** `publishCanonicalSkill` runs with a package source directory that
  exists but contains zero collectible files
- **THEN** the publication carries over the current bundle's package payloads
  (an empty directory cannot represent a valid Skill package, which requires
  a root `SKILL.md`).

**PRESERVED scenario — genuinely package-less Skills:**

- **GIVEN** a Skill whose `local_repo_path` is unset and whose current bundle
  (if any) has no package payloads
- **WHEN** `publishCanonicalSkill` runs
- **THEN** the bundle is published without `files/` payloads exactly as
  before (DB-only Skills remain representable).

**PRESERVED scenario — intact package source:**

- **GIVEN** a package source directory that exists and contains files
- **WHEN** `publishCanonicalSkill` runs
- **THEN** the collected payloads are used unchanged; behavior is identical
  to the pre-fix implementation.

**ADDED scenario — stale path self-heal after carry-over:**

- **GIVEN** a Skill whose DB `local_repo_path` points at a directory that no
  longer exists while its bundle still holds the package payloads
- **WHEN** any DB mutation publishes the skill
- **THEN** the post-publish workspace hydration recreates the writable
  workspace from the bundle and the DB `local_repo_path` is corrected to the
  hydrated workspace path.

## Verification

- `packages/core/tests/canonical-skill-db.test.ts`: regression cases for the
  four scenarios above through the public `CanonicalSkillDB` mutation API.
- Data repair (one-time operation, recorded in `implementation.md`): every
  repaired bundle must expose a non-empty `readSkillResourceBundle`
  `.packageFiles` array and a hydrated workspace after the app relaunches.
