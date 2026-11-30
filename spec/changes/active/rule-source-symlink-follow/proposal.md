# Proposal: rule-source-symlink-follow

## Why

The full canonical repair path (and any staging that reads rule records from
a source database) fails hard when a rule's `targetPath` is a symlink:
`Canonical Rule source is invalid`. Symlinked rule files are a common and
legitimate agent-sharing setup — one AGENTS.md fanned out across tools, or a
file living in an iCloud-synced vault and linked into a repository. A real
instance (`~/Library/Mobile Documents/iCloud~md~obsidian/Documents/YZhuVault/
AGENTS.md → .claude/CLAUDE.md`) blocked `repairCanonicalStorageFromPromptWorkspace`
repeatedly on 2026-09-09, turning a routine recovery into a
`recovery-required` loop.

The deploy path already writes through symlinks (`writeTargetRule` uses
`fsp.writeFile`, which follows links and preserves the shared-file setup), so
the read-side rejection is not a security boundary — it is an inconsistency
that makes symlink setups unusable whenever staging reads them back.

## Scope

- In scope: `readOptionalRuleFile` in
  `apps/desktop/src/main/services/canonical-storage-projector.ts` follows
  symlinks to regular files (read-only, size limit preserved); a dangling
  symlink is treated as a missing file, consistent with the existing
  `target-missing` semantics; symlink cycles still fail loudly.
- Out of scope: canonical bundle payload readers (skill package collector,
  `rule-resource-schema.readText`, container metadata) stay strict — those
  guard internal canonical integrity, not external agent-shared files.

## Risks

- Reads never write through the link, so following cannot modify user data.
- A dangling symlink now reads as "missing" (previously a hard error); the
  existing placeholder/target-missing reconcile paths own that state.

## Rollback

Single-function change; reverting restores the previous rejection behavior.
