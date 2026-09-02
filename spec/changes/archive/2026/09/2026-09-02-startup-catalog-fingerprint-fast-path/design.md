# Design — Startup catalog fingerprint fast path

## Approach

`stageCanonicalStorageDatabase` derives both compared hashes
(`promptGraphHash`, `resourceCatalogHash`) exclusively from filesystem content
under `data/`:

- prompt graph: `catalog.json`, `prompts/`, `folders/`, `tags/`,
  `relations/`, `output-formats/` (via `readPromptCanonicalGraph`)
- resource bundle domains: `skills/`, `rules/`, `mcp/`, `plugins/`,
  `agents/`, `generations/` (via `childBundlePaths` + `readResourceBundle`;
  `bundleCatalogRecords` uses the same domain list and also treats `prompts/`
  bundles as a domain)
- generation media objects under `assets/`

The operational database only contributes preserved tables that are not part
of either hash. Therefore a stat-only fingerprint over exactly that input set
plus the persisted database-side hashes is sufficient to know that staging
would reproduce the same hashes.

New module `packages/core/src/canonical-storage-fingerprint.ts`:

- `CANONICAL_STAGING_ROOT_ENTRIES` — the prompt-graph root entries plus
  `assets`.
- `computeCanonicalStagingFingerprint(dataPath)` — deterministic
  depth-first, sorted walk over the allow-listed roots. Each entry
  contributes relative path, type, size, `mtimeMs`, and (for symlinks) the
  readlink target. Missing allow-listed roots contribute an explicit
  `absent` record so presence/absence is part of the digest. OS metadata
  names (`.DS_Store`, `Thumbs.db`) are skipped, consistent with the shipped
  resource-bundle OS-metadata tolerance policy. Symlinks are never followed.
- Marker I/O: `readCanonicalReconcileMarker(root)` (returns `null` for
  missing/corrupt/unknown-version markers), `writeCanonicalReconcileMarker`
  (atomic temp-file rename under `<root>/cache/`, recursive mkdir).

`canonical-storage-shadow.ts` exports a shared `CANONICAL_RESOURCE_DOMAINS`
constant consumed by `readCanonicalStorageShadow`, `bundleCatalogRecords`,
and the fingerprint allow-list so a newly staged domain cannot be missing
from the fingerprint walk.

`reconcileCatalogWithMaintenance` (desktop self-heal service) gains, after
journal recovery and the clients-closed assertion:

1. read marker; if valid, compute the fingerprint and compare; if equal, run
   `readCatalogHashes` on the operational database inside a try/catch and
   compare against the marker hashes; both equal → return `current`.
2. Any error or mismatch falls through to the existing staged comparison.
3. After a verified `current` or a successful `publishCatalog`, write the
   marker with the freshly computed fingerprint and the verified hashes.

## Safety analysis

- **Filesystem change** → fingerprint mismatch → staged path (unchanged
  behavior).
- **Database-only change** → filesystem matches marker but
  `readCatalogHashes` differs → staged path → rebuild.
- **Crash between `publishCatalog` and marker write** → marker is stale in
  the direction of "older hashes"; either the fingerprint or the hash check
  fails → staged path.
- **Crash leaving owned temporary database files in `data/`** → temp DBs are
  created at the `data/` root, which the allow-list does not include.
- **Corrupted database** → `readCatalogHashes` throws → staged path rebuilds.
- **Marker tampering** → same trust boundary as the local store itself.
- Fast-path exceptions never propagate: any failure degrades to the
  pre-existing path.

## Tradeoffs

- The fast path still runs one full `quick_check` (inside
  `readCatalogHashes`) — kept deliberately as database-side verification.
  Removing it is a possible later trim once field data confirms the win.
- An editing session (runtime publications) leaves the marker stale; the next
  boot pays one staged reconcile and refreshes it. Refreshing the marker from
  publication paths is a recorded follow-up, not part of this change.

## Test plan

- Core unit tests (`packages/core/tests/canonical-storage-fingerprint.test.ts`):
  digest determinism across moved roots; sensitivity to content size/mtime
  changes, additions, removals, symlink retarget; insensitivity to
  `prompthub.db*`, `.trash`, OS metadata, `agent-appearance/`, legacy
  markers; missing-roots contribution; non-directory data root throws.
- Desktop integration tests
  (`apps/desktop/tests/unit/main/canonical-catalog-reconcile-fingerprint.test.ts`):
  fast path on unchanged restart (via injectable evaluator + marker state);
  canonical touch → slow path `current` + marker refresh; content tamper →
  `rebuilt`; database-only drift → `rebuilt`; corrupt/absent/unknown-version
  marker → slow path and rewrite; non-staging changes keep the fast path.
