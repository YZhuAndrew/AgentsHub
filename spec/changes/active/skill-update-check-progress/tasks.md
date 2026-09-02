# Tasks — Skill source update check progress

- [x] 1. Tests first
  - [x] 1.1 Handler tests: snapshot/fingerprint emit progress with `requestId`; silent without.
  - [x] 1.2 Service tests: `withRemoteGitSkillPackage` forwards `cloning-repository` percent and `reading-files` stage.
  - [x] 1.3 Store test: `getInstalledSkillSourceUpdateStatus` threads `requestId` to the preload snapshot call.
  - [x] 1.4 `isOfficialGithubIpv4` covers `20.205.243.166`.
- [x] 2. Main process: progress callback through `withRemoteGitSkillPackage` and the two handlers.
- [x] 3. Preload: `requestId` pass-through for the two APIs.
- [x] 4. Renderer store/workflow: thread `requestId`; set it on `SkillPackageOperationRequest` for source updates.
- [x] 5. Hook: subscribe, filter by active id, expose and clear progress.
- [x] 6. Header UI: localized phase + percent on the check/update button.
- [x] 7. i18n keys in 7 locales.
- [x] 8. DNS hint range addition.
- [x] 9. Full targeted suites green; record implementation evidence.

## Follow-ups (recorded, not in this change)

- Shortening or probing before the 60s github.com clone dead wait is a
  behavior-boundary decision (may kill slow-but-alive clones).
- `yzhu-writer-gzh` / `yzhu-writer-gov` bound to the disappeared
  `github.com/YZhuAndrew/yzhu-skills` need a rebind or detach by the user.
