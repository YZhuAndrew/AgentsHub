# Spec Delta: skill-preview

## ADDED Requirements

### Requirement: Markdown preview resolves relative local images

When a skill Markdown file rendered by `SkillMarkdown` references an image by
a relative path (with or without `./`, `../` segments, percent-encoding, or a
query/hash suffix), and no GitHub markdown base is available, the preview
MUST fetch the referenced file through the existing skill local-file IPC and
render it inline as a data URL.

#### Scenario: relative image in a nested markdown file

- **WHEN** the user opens `docs/guide.md` from a local skill whose repo
  contains `docs/assets/flow.png`, and the markdown contains
  `![flow](assets/flow.png)`
- **THEN** the preview displays the image content of `docs/assets/flow.png`
  resolved relative to `docs/` (the directory of the markdown file)

#### Scenario: path escaping the skill repo

- **WHEN** a markdown file references `![x](../../../../etc/hosts.png)` or an
  absolute URL such as `file:///tmp/x.png`
- **THEN** the resolver does not fetch outside the skill repo; escaping
  relative paths render as a visual fallback with the alt text

#### Scenario: oversized image

- **WHEN** the referenced image exceeds the main-process preview size limit
  and arrives as a `placeholder` entry
- **THEN** the preview renders a visual fallback with the alt text instead of
  a broken image

#### Scenario: GitHub-hosted skill unchanged

- **WHEN** a markdown base exists (GitHub `source_url`/`content_url`)
- **THEN** relative image paths continue to resolve against
  `raw.githubusercontent.com` and the local resolver is not consulted

#### Scenario: surfaces covered

- **THEN** the behavior applies to the Files tab markdown preview
  (`SkillFileEditor`) with base = the selected file's directory, and to the
  Preview tab instructions render (`SkillDetailView`) for skills without a
  GitHub base, with base = the skill repo root

### Requirement: no resolver, no behavior change

When `SkillMarkdown` is rendered without a local image resolver, rendering
MUST remain exactly as before (relative paths pass through unchanged; safe
http(s) images stay lazy; unsafe protocols are replaced by alt text).
