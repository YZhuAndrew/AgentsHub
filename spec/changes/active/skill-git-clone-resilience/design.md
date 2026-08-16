# Design

## Approach

All three fixes stay inside the existing Git-ingress boundary. No schema, IPC
channel, or shared-type changes: the structured failure already carries
`summary`; only its rendering changes.

### DES-001: Adaptive clone timeout (`skill-installer-utils.ts`)

- New exported pure factory `createCloneTimeoutGuard`:

  ```ts
  createCloneTimeoutGuard({
    inactivityMs, overallMs, onInactivity, onOverall, timers?: { setTimeout, clearTimeout }
  }) → { markActivity(), dispose() }
  ```

  Two timers: an inactivity timer reset by `markActivity()` (wired to stderr
  `data` events), and a non-resettable overall timer. Whichever fires first
  wins; `dispose()` cancels both on process close/error.

- Constants: `GIT_CLONE_INACTIVITY_TIMEOUT_MS = 60_000`,
  `GIT_CLONE_OVERALL_TIMEOUT_MS = 600_000`. `GIT_CLONE_TIMEOUT_MS` removed.
- `gitClone` rejects via the guard callbacks (`proc.kill("SIGKILL")` plus the
  specific message), then the DNS hint (below) is appended before rejecting.
- Why stderr-activity instead of percent-deltas: git emits `--progress` lines
  on stderr continuously while transferring; a percent-only reset would stall
  on phases without parseable percentages (counting/compressing/resolving).

### DES-002: GitHub DNS anomaly hint (`skill-installer-remote.ts`)

- New exports:
  - `GITHUB_GIT_IPV4_RANGES: ReadonlyArray<string>` — curated CIDRs from
    GitHub's published Git service ranges: `140.82.112.0/20`,
    `143.55.192.0/20`, `185.199.108.0/22`, `192.30.252.0/22`,
    `20.201.28.144/28`, `4.160.170.0/23`.
  - `isOfficialGithubIpv4(ip): boolean` — CIDR containment check (IPv4 only).
  - `resolveGithubCloneDnsHint(url): Promise<string | null>` — parses the URL,
    returns `null` for non-`github.com` hosts; resolves the host with
    `dns.lookup` bounded by a 3s `Promise.race`; returns the hint string only
    when the resolved address is an IPv4 outside the official ranges.
- `skill-installer-utils.ts` failure paths append the hint with a `; DNS hint:`
  separator. All hint I/O is wrapped so the original error is never delayed
  (beyond the 3s bound) or replaced.
- Decision — allowlist over blocklist: the observed failure class is
  DNS-redirected public IPs, which only an official-range allowlist can
  detect. False positives soften into a harmless suggestion on an
  already-failed clone; false negatives only suppress the hint.

### DES-003: Renderer failure detail

- `services/skill-package-operation.ts#formatSkillPackageOperationError`:
  when `failure.summary` is non-empty, return
  `t("skill.packageFailure.withDetail", { message: copy, detail: summary })`
  instead of `copy`.
- `useCreateSkillGithubImport.ts#formatGitHubImportSummary` (exported for
  tests): when `failed.length > 0`, append a labeled block listing
  `name: message` lines under the existing counts sentence.
- i18n: add `skill.packageFailure.withDetail` and
  `skill.githubImportFailureDetail` to `en`, `zh`, `zh-TW`, `ja`, `fr`, `de`,
  `es`. Main-process diagnostics stay English per project rules; locale copy
  wraps them.

## Affected Modules

| Module | Change |
| --- | --- |
| `apps/desktop/src/main/services/skill-installer-utils.ts` | guard factory, timeout rewiring, hint append |
| `apps/desktop/src/main/services/skill-installer-remote.ts` | GitHub CIDR constants + hint resolver |
| `apps/desktop/src/renderer/services/skill-package-operation.ts` | summary surfacing |
| `apps/desktop/src/renderer/components/skill/useCreateSkillGithubImport.ts` | failure reasons in notice |
| `apps/desktop/src/renderer/i18n/locales/*.json` (7) | two new keys |

## Trade-offs / Risks

- 10-minute overall cap keeps a dead-but-chatty clone from running forever;
  large legit repos (~50MB at 100KB/s ≈ 8.5min) still fit. Recorded as the
  accepted ceiling.
- The curated CIDR list can drift from GitHub's actual publishing; drift only
  changes hint text, never clone outcomes. Follow-up task recorded in
  `tasks.md` to re-sync when GitHub publishes changes.
- Surfacing `summary` widens user-visible diagnostics; the string already
  passes `sanitizeSkillPackageDiagnostic` (credential scrub + 300-char cap)
  in the main process, so no new leak surface.

## Verification

- Unit (main): guard behavior (activity reset, inactivity fire, overall fire,
  dispose); `gitClone` integration with mocked `spawn` + fake timers for all
  three timeout outcomes; hint helper (CIDR boundaries per range, IPv6,
  non-github host, DNS failure, DNS timeout).
- Unit (renderer): detail appended when summary present / absent; import
  summary lists failed reasons; existing formatter tests stay green.
- Full suite + lint; branch coverage reviewed for every new condition.
