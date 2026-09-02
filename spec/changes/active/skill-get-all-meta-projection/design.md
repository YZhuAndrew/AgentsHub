# Design — Skill list metadata projection

Specified only (implementation deferred; see proposal "Why deferred
now"). The future implementation follows the `prompt:getAllMeta` precedent
end to end:

1. `packages/db/src/skill.ts`: `getAllMeta()` — projection query listing
   every column except `content`, `instructions`, `mcp_config`,
   `safety_report`; `rowToSkillMeta` mapper keeps `ai_analysis_summary`.
2. IPC: `SKILL_GET_ALL_META` channel in
   `packages/shared/constants/ipc-channels.ts`, handler in
   `apps/desktop/src/main/ipc/skill/crud-handlers.ts`, preload method
   `getAllMeta` in `apps/desktop/src/preload/api/skill.ts`.
3. Renderer: `loadSkills` (`skill-library-actions.ts`) switches to
   `getAllMeta`; selection hydration fetches the full skill via the
   existing `skill:get` and stores it for detail consumers; batch safety
   scan / export / source-update actions fetch bodies by id at action
   time.

Consumer inventory (drivers for step 3, from the 2026-09-01 audit):
SkillFullDetailPage ×17, skill-registry-actions ×10,
useCreateSkillManualForm ×8, source-update workflow files ×14,
SkillStoreDetail ×7, SkillDetailView ×6, CreateSkillManualEditor ×6,
skill-library-actions ×5, version-utils ×5, SkillVersionHistoryModal ×5.

## Test plan (future)

- db: projection omits body columns and keeps summary metadata (real
  adapter).
- handler: `skill:getAllMeta` returns the projection; invalid input
  rejected.
- renderer: `loadSkills` stores lightweight objects; selecting a skill
  hydrates the body once (dedup); batch safety scan fetches bodies.
