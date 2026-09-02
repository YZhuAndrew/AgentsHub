# Spec Delta — Skill platform distribution (Cherry Studio, copy-only)

## Domain

`specs/skill/spec.md`

## ADDED Requirements

### Requirement: Cherry Studio installs are copy-only

`FR-CHERRY-COPY-001`

Because Cherry Studio's managed-library reconcile deletes symlinked entries in
`Data/Skills` and prunes their catalog rows, AgentsHub SHALL install to Cherry
Studio by copying the full Skill package, and:

- A symlink install request targeting Cherry Studio SHALL copy the package and
  report `requestedMode: "symlink"`, `effectiveMode: "copy"`, and a non-empty
  `fallbackReason` through the standard `SkillPlatformInstallResult` channel.
- The Cherry Studio platform adapter SHALL NOT create symlinks in
  `Data/Skills` under any requested mode.
- Installing over a symlink left by an earlier version SHALL replace the
  symlink with a real copied directory.

#### Scenario: symlink request installs a copy and reports the fallback

- Given a Skill distributed to Cherry Studio with symlink install mode
- When the install completes
- Then `Data/Skills/<folder>` is a real directory (not a symbolic link), the
  registry row exists, and the result reports `effectiveMode: "copy"` with a
  non-empty `fallbackReason`

#### Scenario: older symlink install is upgraded to a copy

- Given `Data/Skills/<folder>` is a symbolic link left by an older AgentsHub
  version
- When the Skill is installed to Cherry Studio again
- Then the link is replaced by a real copied directory with the current
  package contents and the registry row is preserved

## Non-goals

- Changing copy-mode install, status, or uninstall behavior for Cherry Studio.
- Changing symlink behavior for platforms other than Cherry Studio.
