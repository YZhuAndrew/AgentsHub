# Proposal — skills.sh store source quality

## Phase And Status

- Phase: specify
- Status: in progress
- Primary requirement: `FR-SSH-001` (store filter labels follow i18n),
  `FR-SSH-002` (detail-page description survives the current upstream
  layout), `FR-SSH-003` (the skills.sh integration reality is recorded in
  stable docs).
- Exit condition: filter labels localized in all 7 locales; detail parsing
  yields a real description against the current upstream page; suites green.

## Why

The user asked to make skills.sh a first-class source. Investigation
(2026-08-30) shows the integration already exists at first-class level:
`skills-sh-store.ts` scrapes the directory HTML, the store page has
dedicated filters, `store-remote-sync.ts` loads entries, badges and safety
policy recognize the source, and installs flow through the Git package path.
Live verification against today's upstream pages confirmed both the
leaderboard parser and the detail parser still work.

Two genuine defects remain:

1. The store filter labels (`SKILLS_SH_FILTERS`) are hardcoded English
   rendered directly in `SkillStoreFilterBar` — an i18n contract violation
   for all user-facing strings.
2. The upstream detail page no longer renders a "Summary" section heading;
   `parseSkillsShDetail` therefore falls back to
   `"<name> community skill"` and loses the real description that upstream
   now publishes as `<meta name="description">`.

Additionally, skills.sh's JSON API now requires a Vercel OIDC token that
external clients cannot obtain (verified: `authentication_required` for
`/api/v1/skills` and search). The HTML channel is the only catalog transport
and must stay the documented approach.

## Scope

- Localize the filter labels via new `skill.skillsShFilter.*` keys in all 7
  locales; the service keeps stable keys, the component renders `t(label)`.
- Add a meta-description fallback to `parseSkillsShDetail` (existing heading
  extraction keeps priority).
- Record the API-auth reality and live-verification evidence in
  `spec/knowledge/behavior/skills.md`.

## Non-goals

- No authenticated API integration (tokens are unobtainable for third
  parties).
- No catalog breadth expansion beyond what the leaderboard pages expose.
- No change to skills.sh install/update semantics (already spec'd and
  hardened by `skill-source-identity-contract`).

## Risks

- Upstream layout drift is inherent to HTML parsing; the meta-description
  fallback reduces coupling to one less layout feature.

## Rollback

Revert commits; no data or contract changes.
