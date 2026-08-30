# Implementation — shared skill directory consumers

## What shipped

- `SharedSkillDistributionTarget.knownConsumers: ["Warp"]` with the
  rationale (agents natively reading `~/.agents/skills` stay out of
  `SKILL_PLATFORMS`; the shared target is their distribution path).
- Renderer `getSkillDistributionTargetName` interpolates consumers:
  `skill.sharedTargetLabelWithConsumers` ("Shared Agent Skills (Warp)")
  added to all 7 locales; plain label preserved when no consumers exist.
- Contract test (`packages/shared`): consumers recorded, no
  SKILL_PLATFORMS entry duplicates a recorded consumer, shared target
  projected exactly once.
- Renderer test: consumer interpolation, plain-label fallback, native
  platforms unchanged.
- Stable doc `skills.md` §3.3 synced: consumer registration rule and the
  vercel-labs/skills directory alignment convention.

## Verification

- `packages/shared` npm test: passed; desktop
  `shared-skill-distribution-target.test.ts` 3/3.
- `tsc --noEmit` (shared, desktop), eslint on touched files: clean.
