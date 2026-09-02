# Design — Resource bundle OS-metadata tolerance

## Approach

- Reuse the existing `OS_METADATA_FILE_NAMES` set from
  `packages/core/src/storage-inventory.ts` (same convention as the shipped
  canonical-graph inventory tolerance).
- `resource-bundle.ts`:
  - `inspectInventoryEntry` returns early for OS-metadata names (no
    undeclared rejection, no `found` registration).
  - `readResourceBundle` skips declared payloads whose basename is OS
    metadata (no presence requirement, no hash verification).
- Enumerators add an `OS_METADATA_FILE_NAMES.has(entry.name)` skip next to
  their existing directory-ignore checks.

## Affected modules

- `packages/core/src/resource-bundle.ts`
- `packages/core/src/canonical-skill-library.ts`
- `packages/core/src/canonical-plugin-library.ts`
- `packages/core/src/plugin-library/package-materialization.ts`
- `apps/desktop/src/main/services/canonical-storage-projector.ts`
- Tests: `packages/core/tests/resource-bundle.test.ts`,
  `tests/canonical-skill-workspace-hydration.test.ts`,
  `tests/canonical-plugin-library.test.ts`

## Tradeoffs

- Verification cost is unchanged; no manifest migration needed for
  already-poisoned user data.

## Verification

- `cd packages/core && pnpm test`: 56 files / 591 tests passed
- `apps/desktop` typecheck + lint: clean
- `canonical-storage-authority.test.ts`: 9 passed
