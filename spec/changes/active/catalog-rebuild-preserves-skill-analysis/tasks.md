# Tasks: catalog-rebuild-preserves-skill-analysis

- [x] Diagnose recurring skill-index wipe; confirm `catalog-rebuilt` events
      match every loss (startup.log, 20 events 2026-08-28 → 2026-09-04).
- [x] Record the storage boundary (files own content; analysis is DB-only;
      staging must carry DB-only state forward).
- [x] Core: failing test for analysis preservation in
      `stageCanonicalStorageDatabase` (survivor kept, phantom dropped, counter
      reported, no-source unchanged).
- [x] Core: implement `preserveSkillAnalysisFields` in
      `canonical-storage-shadow.ts`.
- [x] Desktop: end-to-end assertion in `canonical-storage-self-heal.test.ts`
      that a catalog reconcile replace keeps analysis fields.
- [x] Run core tests and desktop unit suite; lint clean.
- [ ] User re-indexes once more on the fixed build; verify index survives the
      next `catalog-rebuilt` startup.
