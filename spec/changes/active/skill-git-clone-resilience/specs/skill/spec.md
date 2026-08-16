# Skill Git Clone Resilience — Behavior Delta

## Domain: skill (Git-backed package ingress)

### ADDED Requirements

#### FR-001: Progress-aware clone timeout

- `gitClone` SHALL abort a clone when git produces no output on stderr for 60
  consecutive seconds (inactivity timeout).
- `gitClone` SHALL abort a clone that runs longer than 10 minutes overall
  (overall cap), regardless of activity.
- Any stderr output SHALL reset the inactivity deadline; object-transfer
  progress callbacks are unaffected.
- The inactivity failure message SHALL state the no-progress window and the
  sanitized URL. The overall-cap failure message SHALL state the maximum
  duration and the sanitized URL.

#### FR-002: GitHub DNS anomaly hint on clone failure

- When a clone of a `github.com` URL fails (timeout or non-zero exit), the
  main process SHALL best-effort resolve the host and, if it resolves to an
  IPv4 outside GitHub's published Git service ranges, append a hint to the
  failure diagnostic naming the resolved address and suggesting a Git proxy
  configuration.
- The check SHALL be best-effort: DNS failures, timeouts, IPv6 results, and
  non-`github.com` hosts produce no hint and never block the original error.
- The published ranges are a curated constant (see design); a missed new
  GitHub range only softens the hint, it never blocks a clone.

#### FR-003: User-visible failure detail

- `formatSkillPackageOperationError` SHALL append the sanitized
  `failure.summary` to the localized failure copy when a summary exists, via
  the new key `skill.packageFailure.withDetail` (all 7 locales).
- The GitHub import summary SHALL list each failed skill with its error
  reason after the aggregate counts, using the new label key
  `skill.githubImportFailureDetail` (all 7 locales).

### MODIFIED Requirements

- The previous fixed 60s `GIT_CLONE_TIMEOUT_MS` contract is REMOVED and
  replaced by FR-001. Callers observe the same rejection shape (Error with
  sanitized diagnostic); only the timing condition and message text change.

### Scenarios

- Slow-but-active clone (e.g. 6.7MB at 120KB/s ≈ 56s+ of continuous transfer):
  completes instead of being killed at 60s.
- Stalled clone (connection blackholed, no git output): aborts after 60s of
  silence with "no progress" message.
- Clone exceeding 10 minutes while emitting output: aborts with
  maximum-duration message.
- `github.com` → `172.182.252.133` and clone fails: error detail contains the
  resolved address and proxy suggestion.
- `github.com` → `140.82.121.4` and clone fails: no DNS hint.
- Install failure with summary "Git clone timed out ...": Store toast shows
  localized copy plus the summary detail.
- GitHub import with one failed skill: notice shows counts plus
  "skill-name: reason" line.

## Traceability

| Requirement | Design    | Verification | Task    |
| ----------- | --------- | ------------ | ------- |
| `FR-001`    | `DES-001` | `TEST-001`   | `T-001` |
| `FR-002`    | `DES-002` | `TEST-002`   | `T-002` |
| `FR-003`    | `DES-003` | `TEST-003`   | `T-003` |
