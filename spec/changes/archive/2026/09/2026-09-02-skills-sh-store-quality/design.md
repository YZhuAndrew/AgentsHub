# Design — skills.sh store source quality

## FR-SSH-001: Label localization

- `skills-sh-store.ts`: `SKILLS_SH_FILTERS` entries gain
  `labelKey: "skill.skillsShFilter.<key>"`; the plain `label` field is
  removed so no hardcoded string can render.
- `SkillStoreFilterBar.tsx` (`SkillsShFilters`): resolve labels with
  `const { t } = useTranslation(); t(filter.labelKey)`.
- New keys in all 7 locales (en, zh, zh-TW, ja, fr, de, es):
  `all`, `trending`, `hot`, `official`, `audits`, `react`, `nextjs`,
  `design`, `mobile`, `agentWorkflows`, `databases`, `testing`, `marketing`.
  Proper nouns (react, nextjs) keep identical values across locales.

## FR-SSH-002: Meta-description fallback

- `parseSkillsShDetail` extracts
  `<meta name="description" content="...">` (falling back to
  `property="og:description"`) via a bounded regex, decodes HTML entities
  with the existing `decodeHtmlEntities`, normalizes whitespace, and uses
  the result only when the "Summary" heading section is empty.
- Precedence: Summary section → meta description → frontmatter description →
  generic fallback. (Upstream SKILL.md frontmatter still wins at install
  time per the stable "staged frontmatter is authoritative" rule; this only
  affects catalog card metadata.)

## FR-SSH-003: Doc sync

- `spec/knowledge/behavior/skills.md` §2.1 skills.sh bullet gains the
  transport-reality sentence (API gated by Vercel OIDC, HTML is the
  transport).

## Verification

- Extend `tests/unit/services/skills-sh-store.test.ts`: meta fallback
  precedence cases (both / meta-only / neither).
- Extend the filter bar test (or add one under
  `tests/unit/components/`): labels render through `t()`.
- Live verification (manual, not committed as network tests): leaderboard
  and detail parsing verified against upstream HTML on 2026-08-30; evidence
  recorded in `implementation.md`.
- i18n completeness: all 7 locale files carry the 13 keys (checked by the
  existing locale regression tests where present).
