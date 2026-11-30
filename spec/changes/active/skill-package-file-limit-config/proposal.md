# Proposal: Skill Package Single-File Size Limit Configuration

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-SKILL-PKG-001`
- Exit condition: default 64 MB limit enforced with a file-specific error message, configurable via Settings, verified by unit + integration tests across core and desktop.

## Why

Users importing Skill packages from GitHub (example: `feitangyuan/onetake`) hit
"Canonical Skill package file limit exceeded" with no indication of which file
failed, how large it is, or what the limit is. The hardcoded 16 MB single-file
guard in `packages/core/src/canonical-skill-library.ts` rejects the repository's
17.9 MB demo video, so the whole import fails even though the package is 104
files and perfectly manageable. The guard exists to protect the canonical
bundle storage and workspace hydration from unbounded payloads; the protection
is valid, but the default is too tight for modern Skill packages that carry
demo media, and the error is not actionable.

## Scope

- In scope:
  - Raise the default single-file limit from 16 MB to 64 MB.
  - Include the offending relative path, its size, and the configured limit in
    the error message.
  - Make the limit user-configurable (settings key `skillPackageMaxFileMb`,
    integer MB, range 1–1024, default 64) end-to-end: shared contract, core
    runtime configuration hook, desktop main reader + startup/save side
    effects, renderer settings store + Skill Settings UI, 7 locales.
- Out of scope:
  - `canonical-plugin-library.ts` keeps its own 5 MB guard (plugin packages
    are a different subsystem; a follow-up may reuse the same pattern).
  - The 4,000-entry file-count guard stays fixed.
  - CLI/web packages keep the default 64 MB (they do not expose the desktop
    settings UI).
  - CLI secret-scan limits (`skills/package-policy.ts`) are unrelated and
    unchanged.

## Risks

- Larger limits allow bigger canonical bundles: workspace hydration copies
  every file, so a 1 GB limit could slow skill open/detail flows. Mitigated by
  the 1024 MB ceiling and by keeping the default at 64 MB.
- Module-level limit state in core must be reset between tests to avoid
  cross-test leakage (same class of problem as `installedSourceCheckCache`).

## Rollback Thinking

- The setting is additive; removing the settings key falls every consumer back
  to the shipped default constant. No schema or stored-bundle migration is
  involved: existing bundles stay valid regardless of the limit value.

## Related Records

- Issue: none (user-reported import failure, 2026-10-09).
- Stable workflow/knowledge docs: `spec/knowledge/behavior/*` canonical skill
  publication behavior; update on convergence if the docs mention package
  guards.
