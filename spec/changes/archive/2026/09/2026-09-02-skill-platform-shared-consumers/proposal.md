# Proposal — shared skill directory consumers

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-SHR-001` (the shared `~/.agents/skills` target
  records and surfaces which agents natively read it).
- Exit condition: the shared target label shows its known consumers
  (Warp); the shared-target contract test enforces that consumers never
  duplicate as platforms; suites green.

## Why

skillkit research (2026-08-30) documents that Warp natively reads
`~/.agents/skills` as its skill home — the same directory AgentsHub's
experimental shared target distributes to. Per the stable spec, the shared
directory must not become a `SKILL_PLATFORMS` entry; instead the shared
target records its known consumers and surfaces them in its label, so users
see that one distribution already covers those agents without duplicate
discovery ambiguity.

## Scope

- `SharedSkillDistributionTarget.knownConsumers` (`["Warp"]`).
- Renderer shared-target label interpolates consumers via
  `skill.sharedTargetLabelWithConsumers` (7 locales).
- Stable doc sync: `skills.md` §3.3 records the consumer relationship and
  the vercel-labs/skills directory alignment convention.

## Non-goals

- No `warp` platform entry (deliberate; see spec §3.3).
- No change to Cline/Kimi platform roots (their matrix entries predate the
  skillkit research and use their own roots).

## Rollback

Revert; the field and label change are additive.
