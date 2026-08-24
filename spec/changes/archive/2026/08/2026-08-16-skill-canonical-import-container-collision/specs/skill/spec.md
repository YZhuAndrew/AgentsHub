# Skill Canonical Import Container Collision — Behavior Delta

## Domain: skill (storage layout / package ingress)

### ADDED Requirements

#### FR-001: Authority-aware managed skills directory

- Under `canonical-files` local authority, the legacy managed Skill
  container root (`getSkillsDir()`) SHALL resolve to
  `<user data>/cache/skill-containers`, keeping variant containers
  (`<container>/{repo/, .prompthub/}`), the package-lifecycle staging root,
  and remote-import temp directories out of the canonical bundle tree
  (`data/skills`).
- Under `database-catalog` authority (and legacy layouts), `getSkillsDir()`
  SHALL continue to resolve to the runtime storage context's `skillsPath`.

#### FR-002: Git-package import succeeds under canonical authority

- Installing a `remote-git` Skill package under `canonical-files` authority
  SHALL complete: the canonical bundle at `data/skills/<encode(skillId)>`
  SHALL pass strict bundle inventory (no `.prompthub`, no `repo/` inside),
  the variant container SHALL materialize under `cache/skill-containers`,
  and the installed skill's `local_repo_path` SHALL point at the hydrated
  `cache/skill-workspaces` projection.

### MODIFIED Requirements

- The managed "AgentsHub" platform scan root follows `getSkillsDir()` and
  therefore moves to `cache/skill-containers` under canonical authority.
  `data/skills` (the bundle tree) was never a valid platform scan source.

### Scenarios

- Fresh install of a Git-backed skill on a canonical-authority device:
  completes; `data/skills` contains only bundle-shaped directories.
- Same install on a database-catalog device: container lands at
  `data/skills/<instanceKey>` exactly as before.
- Interrupted install recovery under canonical authority: recovery
  manifests referencing `cache/skill-containers/<key>/repo` validate.
- Existing canonical bundles are never read from a path that contains
  `.prompthub`.

## Traceability

| Requirement | Design    | Verification | Task    |
| ----------- | --------- | ------------ | ------- |
| `FR-001`    | `DES-001` | `TEST-001`   | `T-001` |
| `FR-002`    | `DES-001` | `TEST-002`   | `T-002` |
