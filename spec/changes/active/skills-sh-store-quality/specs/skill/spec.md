# Spec Delta — Skills / skills.sh Store Source

## Added Requirements

### FR-SSH-001: Localized store filter labels

- Skills.sh store filter labels MUST come from i18n keys
  (`skill.skillsShFilter.*`) and MUST be present in all 7 locales. The
  service keeps the stable filter keys and paths; labels are presentation.

#### Scenarios

- Given the store page on the skills.sh source, when the filter bar renders,
  then labels follow the active locale and no hardcoded English remains in
  the component path.

### FR-SSH-002: Detail description fallback

- `parseSkillsShDetail` MUST prefer the "Summary" heading section, and when
  that section is absent from the upstream layout, MUST fall back to the
  page's `<meta name="description">` (HTML-entity decoded, whitespace
  normalized) before the generic `"<name> community skill"` fallback.

#### Scenarios

- Given a detail page without a "Summary" heading but with a meta
  description, when parsed, then the RegistrySkill description is the meta
  description.
- Given a detail page with both, when parsed, then the Summary section wins.
- Given a detail page with neither, when parsed, then the generic fallback
  applies.

### FR-SSH-003: Stable documentation of the transport reality

- `spec/knowledge/behavior/skills.md` MUST record that skills.sh's JSON API
  requires a Vercel OIDC token (unobtainable for external clients) and that
  the directory transport is the public HTML pages, with the parser
  fallbacks this implies.

#### Scenarios

- Given a contributor planning skills.sh work, when reading the stable doc,
  then they find the transport decision and its evidence instead of
  assuming an open API.
