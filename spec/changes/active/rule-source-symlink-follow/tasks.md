# Tasks: rule-source-symlink-follow

- [x] Write failing projector tests: symlinked rule target staging succeeds;
      dangling symlink target follows placeholder-skip semantics.
- [x] Implement symlink following in `readOptionalRuleFile`.
- [x] Run desktop projector + canonical suites and core suite for
      regressions.
- [x] Verify with the live rules database that staging passes the iCloud
      vault symlink records that blocked recovery on 2026-09-09.
- [x] Record results in `implementation.md`; link from the wipe-defense
      change follow-up list.
