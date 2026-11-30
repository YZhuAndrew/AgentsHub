# Design: canonical-skill-package-wipe-defense

## Change locality

One production file changes: `packages/core/src/canonical-skill-library.ts`.

`publishCanonicalSkill` currently computes:

```ts
const packageFiles = sourcePath
  ? collectPackageFiles(sourcePath)
  : (current?.packageFiles.map((file) => ({
      path: file.path,
      sourcePath: file.absolutePath,
    })) ?? []);
```

The `sourcePath === null` branch already carries over the current bundle's
payloads. The dangerous branch is `sourcePath` set but unresolvable (missing
directory) or collectible-empty: `collectPackageFiles` returns `[]` and the
whole-bundle publication swap erases `files/` permanently.

## Fix

Collapse both branches behind one carry-over guard:

```ts
const collectedPackageFiles = sourcePath
  ? collectPackageFiles(sourcePath)
  : [];
const packageFiles =
  collectedPackageFiles.length === 0 &&
  current &&
  current.packageFiles.length > 0
    ? current.packageFiles.map((file) => ({
        path: file.path,
        sourcePath: file.absolutePath,
      }))
    : collectedPackageFiles;
```

Properties:

- Intact source directory → unchanged behavior.
- Missing/emptied source with existing bundle payloads → carry-over. Because
  the skill and version dimensions are also unchanged in the wipe scenario,
  `isCanonicalSkillPublicationUnchanged` skips the publication entirely (no
  revision bump, no directory swap). If skill/versions did change, the
  publication reuses the current bundle's bytes; `publishCanonicalEntries`
  runs `prepare(stagePath)` before the prior swap, so the source bytes are
  still the pre-swap ones.
- No current payloads (fresh or DB-only skill) → `[]`, as before.
- After any such publication, `CanonicalSkillDB.publish` re-runs
  `hydrateCanonicalSkillWorkspace`, which recreates the cache workspace and
  corrects a stale `local_repo_path` — turning the previously sticky wiped
  state into a self-healing one.

`collectPackageFiles` itself keeps returning `[]` for a missing directory;
it stays a pure collector. The policy (carry over vs. accept empty) belongs
to the publisher, which knows whether a current bundle exists.

## Explicitly not changed here

- `canonical-storage-projector.ts` `collectSkills` has the same
  existsSync→[] pattern. Its output only replaces bundle directories during
  authority (re-)establishment; first establishment has no prior bundles, and
  re-establishment routes existing state through recovery artifacts. Carrying
  over across that boundary needs its own review of the recovery flow and is
  recorded as a follow-up, not silently changed here.
- The renderer error wrapper that surfaces local snapshot validation failures
  as「来源暂时不可用」(remote-source-unavailable) is a UX/i18n change across
  seven locales; recorded as a follow-up issue.

## Data repair design (one-time)

Source of truth for the repair: upgrade safety point
`backups/safety-points/upgrades/v0.8.4-2026-09-02T11-50-34-476Z/data/skills`
(262/262 bundles with intact `files/`, taken 2026-09-02 19:50 local, before
the 2026-09-06 wipe window).

Procedure, with the desktop app fully quit:

1. For every bundle under `data/skills/<id>` whose `files/` directory is
   missing, copy `files/` from the safety point bundle with the same id.
   Bundles not present in the safety point (created after 2026-09-02) are
   listed for remote re-fetch instead of being touched.
2. For every repaired bundle, regenerate the manifest through the production
   code path (`publishCanonicalSkill` with an explicit
   `packageSourcePath`), because `readSkillResourceBundle` derives package
   payloads from manifest entries — a restored directory without manifest
   entries stays invisible to hydration and snapshots.
3. Run `hydrateCanonicalSkillWorkspace` for repaired skills so the writable
   cache workspace exists immediately.
4. Relaunch the app; the startup reconcile re-hydrates the remaining
   workspaces and the catalog reconcile marker/fingerprint flow picks up the
   restored trees.

The repair script lives under `scripts/` (repository automation), never
writes when the target `files/` already exists, and prints a per-skill
summary plus a final count for the change record.
