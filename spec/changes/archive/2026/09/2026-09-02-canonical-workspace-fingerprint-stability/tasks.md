# Tasks — Canonical workspace fingerprint stability

- [x] Empirical confirmation: DB row diff shows `directory_fingerprint`
      changes every iteration; manifest diff shows only `skill.json`
      `updatedAt` changes; revision climbs per second while the detail page
      is open
- [x] Ignore `.canonical-bundle-hash` in shared package scans
- [x] Realm-safe `ArrayBuffer.isView` for fingerprint entry data
- [x] Shared predicate tests (node:test)
- [x] Desktop fingerprint stability tests (real walker, temp directory)
- [x] Detail page auto-sync once-per-skill guard
- [x] shared + core suites green; desktop typecheck/lint clean
- [x] Residual sweep (2026-08-29): exclude the marker from the desktop
      canonical storage projector's package inventory (second scanner the
      first fix missed)
- [x] Residual sweep (2026-08-29): realm-safe `ArrayBuffer.isView` in
      `getEntryContentHash` (`computeDirectoryFingerprint` path)
- [x] Residual sweep (2026-08-29): unchanged-skip guard in
      `publishCanonicalSkill` (revision stays stable for no-op mutations)
- [x] Foreign-realm fingerprint test, projector marker test, publish-guard
      tests; core 593 tests + desktop 5740 tests green, typecheck + lint
      clean
