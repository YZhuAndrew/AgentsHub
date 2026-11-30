# Proposal: skill-md-preview-local-images

## Why

In the skill detail page's Files tab, opening a Markdown file preview cannot
display images referenced by relative paths (e.g. `![screenshot](assets/ui.png)`
or `![flow](./diagrams/flow.png)`). Root cause: `SkillFileEditor` renders
`SkillMarkdown` without any path base, and `resolveGitHubMarkdownUrl`
(`detail-utils.ts`) passes relative image paths through unchanged when no
GitHub base exists. The resulting `<img src="./assets/ui.png">` resolves
against the renderer's own origin (dev server or packaged renderer directory)
and always fails to load.

The same defect affects the detail Preview tab (`SkillDetailView`) for local
skills without a GitHub `source_url`: their SKILL.md instructions render with a
null markdown base, so relative images break there too.

The existing data channel for reading skill repo files as data URLs
(`skill:readLocalFile` / `skill:readLocalFileByPath` with
`includePreviewData`) is only used by the single-file resource preview; the
inline markdown path never consumes it.

## Scope

- Renderer-only fix: resolve relative image references inside rendered
  Markdown to data URLs fetched through the existing skill local-file IPC.
- Cover both surfaces that render local Markdown with a null base:
  - Files tab (`SkillFileEditor`) — base is the directory of the selected file.
  - Preview tab (`SkillDetailView` instructions) — base is the skill repo root.
- No main-process, protocol, shared-contract, or sanitize-schema changes.
  The component override replaces `src` after `rehype-sanitize` runs, so the
  sanitize pipeline is untouched.
- GitHub-hosted skills keep the existing raw.githubusercontent.com resolution;
  the resolver only engages for relative paths when no base exists.

## Risks

- A single image larger than 5 MB returns a `placeholder` entry from the main
  process (`MAX_PREVIEW_FILE_SIZE_BYTES`) and renders as a visual fallback
  instead of the image. Accepted: preview images in skill docs are typically
  far below this bound, and streaming beyond it would require a new protocol
  boundary (rejected for change-locality reasons).
- Path traversal inside markdown is blocked twice: the renderer normalizes and
  rejects escapes before calling IPC, and the main-process
  `readLocalRepoFileByPath` remains the authoritative boundary (symlink
  rejection + `isPathWithin`).

## Rollback

Revert the renderer changes; markdown preview falls back to the current
behavior (relative images broken, all other rendering unaffected).
