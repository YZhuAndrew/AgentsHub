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
