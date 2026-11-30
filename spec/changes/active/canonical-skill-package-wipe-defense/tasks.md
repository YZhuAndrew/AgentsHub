# Tasks: canonical-skill-package-wipe-defense

- [x] Diagnose wipe state on disk (201/272 bundles missing `files/`), confirm
      root cause chain in `canonical-skill-library.ts` and locate the
      full-fidelity recovery source (v0.8.4 safety point, 2026-09-02).
- [x] Write failing regression tests in
      `packages/core/tests/canonical-skill-db.test.ts` covering: missing
      source directory carry-over, emptied source directory carry-over,
      package-less skill preserved, intact source unchanged, stale
      `local_repo_path` self-heal after mutation.
- [x] Implement the carry-over guard in `publishCanonicalSkill`.
- [x] Run the targeted core suites, then the desktop unit suite for
      regressions.
- [x] Build and run the one-time repair script (app quit required): restore
      `files/` from the safety point, regenerate manifests via
      `publishCanonicalSkill`, hydrate workspaces, report per-skill summary
      and any skills that cannot be repaired locally.
- [x] Relaunch the app and verify: file panels repopulate, update snapshot
      succeeds, no bundle remains with zero package payloads among previously
      wiped ids.
- [x] Record executed repair results and verification in
      `implementation.md`; file the follow-ups (projector vector, renderer
      error wrapping, iCloud symlink rule source).
