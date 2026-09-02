# Proposal — Resource bundle OS-metadata tolerance

## Phase And Status

- Phase: implement
- Status: implemented (user-verified pending)
- Primary requirement: `FR-CAN-001` (startup must not be blocked by OS metadata)
- Exit condition: startup reconciliation survives declared-but-missing and
  undeclared `.DS_Store`/`Thumbs.db` entries; enumerators stop recording them.

## Why

Post-merge field report: the packaged app failed to start with
`resource bundle missing payload: files/.DS_Store` raised from
`reconcileCanonicalWorkspaces`. Root cause chain:

1. Skill/Plugin package enumerators record every regular file in a package,
   including OS metadata (Finder's `.DS_Store`, Explorer's `Thumbs.db`).
2. Resource-bundle manifests therefore declared `files/.DS_Store` payloads.
3. A later cleanup (fork cleanup flows or external tooling) removed those
   files without rewriting manifests.
4. The shared bundle verifier treats a declared-but-missing payload as a
   fatal integrity error, so DB open → startup failed.

Same defect class as the previously shipped canonical-graph OS-metadata and
`.trash` tolerances, now in the newer upstream resource-bundle layer.

## Scope

- In scope:
  - `packages/core/src/resource-bundle.ts`: verifier and inventory ignore
    OS-metadata names (declared entries become optional; undeclared entries
    are skipped instead of rejected).
  - Enumerators stop recording OS metadata: `canonical-skill-library.ts`,
    `canonical-plugin-library.ts`, `plugin-library/package-materialization.ts`
    (snapshot + fingerprint), `apps/desktop/.../canonical-storage-projector.ts`.
  - Tests reproducing the startup failure and the enumerator behavior.
- Out of scope:
  - Manifest rewriting/migration of already-published bundles (tolerance
    makes it unnecessary).
  - Integrity semantics for non-metadata payloads (unchanged, still fatal).

## Risks

- A real integrity failure named exactly `.DS_Store`/`Thumbs.db` would be
  tolerated instead of reported. Accepted: these names are never legitimate
  bundle content on any supported platform.

## Rollback Thinking

Revert the verifier skip and enumerator filters; no data-format change.
