# Tasks — Startup catalog fingerprint fast path

- [x] Core: export shared `CANONICAL_RESOURCE_DOMAINS` from
      `canonical-storage-shadow.ts` and consume it in both enumerators
- [x] Core: `canonical-storage-fingerprint.ts` — allow-list stat walk digest,
      marker read/write with atomic rename and version gating
- [x] Desktop: fast-path branch + marker refresh in
      `reconcileCatalogWithMaintenance`; injectable evaluator for tests
- [x] Tests-first: core fingerprint unit tests (determinism, sensitivity,
      insensitivity, error path)
- [x] Tests-first: desktop reconcile integration tests (fast hit, both
      mismatch directions, marker corruption, marker refresh)
- [x] Suites: `pnpm --filter @agentshub/core test` (636/636), targeted
      desktop tests, lint + typecheck green
- [x] Docs: implementation.md with verification record and follow-up notes
      (runtime marker refresh, quick_check trim)
