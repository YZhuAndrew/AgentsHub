# Design: rule-source-symlink-follow

## Change locality

One function changes: `readOptionalRuleFile` in
`apps/desktop/src/main/services/canonical-storage-projector.ts`.

Current behavior rejects any symlink outright via `lstat` +
`isSymbolicLink()`. The reader serves three path kinds from rule records
(`managedPath`, `targetPath`, version `filePath`), all of which can
legitimately be agent-shared symlinks; the deploy path (`writeTargetRule`)
already writes through them with plain `fsp.writeFile`.

## Fix

```ts
const stats = fs.lstatSync(filePath);
const resolved =
  stats.isSymbolicLink() ? fs.statSync(filePath) : stats;
if (!resolved.isFile() || resolved.size > MAX_RULE_FILE_BYTES) {
  throw new Error(`Canonical Rule source is invalid: ${filePath}`);
}
return fs.readFileSync(filePath, "utf8");
```

Semantics:

- Symlink to a regular file → followed, content read, size limit applied to
  the resolved target.
- Dangling symlink → `statSync` throws ENOENT → the existing catch maps it
  to `undefined` ("missing"), which feeds the established
  placeholder/`target-missing` reconcile paths.
- Cycle / permission errors → non-ENOENT → rethrown; staging fails loudly.
- The reader is copy-only (content goes into staging); nothing is ever
  written through the link.

## Explicitly not changed

- `collectPackageFiles` (skill packages), `rule-resource-schema.readText`,
  and `canonical-rule-db` container metadata readers stay strict: they guard
  internal canonical bundle integrity where every byte is manifest-pinned,
  unlike external rule sources which are user-owned files read for staging.

## Verification design

- Two projector tests: symlinked target staging succeeds; dangling symlink
  target exercises the placeholder-skip path. Both reproduced
  "Canonical Rule source is invalid" before the fix.
- Real-data verification: run `stageCanonicalStorageDatabase` (or the
  equivalent projector entry) against the live data root with the live
  database as operational source — its rules records include the two iCloud
  vault rows whose `target_path` is the symlink that blocked the 2026-09-09
  recovery.
