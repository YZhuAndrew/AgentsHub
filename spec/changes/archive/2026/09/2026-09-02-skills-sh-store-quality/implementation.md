# Implementation — skills.sh store source quality

## What shipped

- `parseSkillsShDetail`: meta-description fallback. When the upstream
  "Summary" heading section is absent, the RegistrySkill description now
  comes from `<meta name="description">` (then `og:description`), entity
  decoded and whitespace normalized; the parse gate accepts pages that
  carry a meta description even without Summary/SKILL.md sections.
  Precedence: Summary section → meta description → frontmatter description
  → generic fallback.
- Filter label i18n: `SKILLS_SH_FILTERS` entries carry `labelKey`
  (`skill.skillsShFilter.*`) instead of hardcoded English labels;
  `SkillStoreFilterBar` renders `props.t(filter.labelKey)` per the file's
  existing translation convention. 13 keys added to all 7 locales (en, zh,
  zh-TW, ja, fr, de, es).

## Investigation record (2026-08-30, live upstream)

- `GET https://skills.sh/api/v1/skills` and `/api/v1/skills/search` return
  `authentication_required`; the documented auth is a Vercel OIDC token
  that external clients cannot mint. The public HTML pages remain the only
  catalog transport — `https://skills.sh` 308-redirects to
  `https://www.skills.sh`, and the page HTML still embeds parseable
  detail-path links (377 KB trending page) and `"totalSkills"` counters.
- Leaderboard parse verified against the live trending page (entries with
  rank and weekly installs, including `/site/...` non-GitHub entries).
- Detail parse verified against a live skill page: `source_url` resolves to
  the GitHub repo, `store_url` keeps the skills.sh detail path, and with
  the new fallback the description comes from the meta description instead
  of the generic `"<name> community skill"` placeholder.
- Update/badge matching for skills.sh-installed skills uses the stable
  per-skill identity (`skills-sh|<detail-path>` hash, persisted as an
  authoritative id); the sibling-collision class is eliminated by
  `skill-source-identity-contract`.

## Verification

- `tests/unit/services/skills-sh-store.test.ts`: 19/19 (three new meta
  fallback precedence cases).
- i18n-related suites: 82 tests passing; all 7 locales carry the 13 new
  keys.
- Touched-file eslint clean; desktop `tsc --noEmit` clean; full desktop
  suite re-run after the changes.

## Stable doc sync

- `spec/knowledge/behavior/skills.md` §2.1 skills.sh bullet now records the
  API-auth reality, the HTML transport decision, the meta-description
  fallback, and the i18n requirement for filter labels.
