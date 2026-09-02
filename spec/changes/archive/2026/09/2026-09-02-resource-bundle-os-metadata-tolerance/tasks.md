# Tasks — Resource bundle OS-metadata tolerance

- [x] Reproduce: declared-missing `files/.DS_Store` fails `readResourceBundle`
- [x] Reproduce: undeclared `.DS_Store`/`Thumbs.db` inside bundle fails
- [x] Verifier + inventory ignore OS-metadata names
- [x] Non-metadata missing payload still rejected (regression guard)
- [x] Skill canonical collector excludes OS metadata (workspace-level test)
- [x] Plugin canonical collector excludes OS metadata (bundle payload test)
- [x] Plugin snapshot + fingerprint walkers exclude OS metadata
- [x] Desktop canonical storage projector excludes OS metadata
- [x] core suite 591 tests green; desktop typecheck/lint clean
- [x] Layer 2: skill/plugin schema projections skip OS metadata in packageFiles
- [x] Hydration regression test for poisoned manifest (592 tests green)
